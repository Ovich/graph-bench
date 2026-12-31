// An experiment's file taken as it is now, the experiment the same: its questions changed are a new set, asked of whatever
// is judged from then on.
import type {
	ExperimentFile,
	Rubric,
	RubricChange,
} from "@graph-bench/contracts";
import { Compare, type Sides } from "../compare";
import type { VerbContext } from "../lib/verb-handler";
import type {
	ExperimentRecord,
	ExperimentSetup,
	Records,
	VersionRecord,
} from "../records";
import { Versions } from "../versions";
import { casesKept } from "./case-naming";
import type { Plan } from "./plan";
import {
	judgedOf,
	originalIn,
	referenceOf,
	samplesOf,
} from "./reading/experiment-state";
import { questionsOf } from "./reading/final-step";
import { rubricsOf } from "./reading/rubric-history";
import { confirmingOn, wantedOf } from "./reading/waves";
import { comparisonsSetAside, isOriginalAlone } from "./resetting";
import { Work } from "./work";

/** Whether a file still asks for this experiment: the same step, final step and original. Its questions and
 * its list of cases may differ. */
export function isSameExperiment(
	folder: string,
	{ file, original }: ExperimentSetup,
	read: ExperimentFile,
): boolean {
	const before = file.read;
	return (
		Bun.deepEquals(before.workOn, read.workOn) &&
		Bun.deepEquals(before.final, read.final) &&
		(before.original === read.original ||
			Versions.namesCommit(folder, read.original ?? "HEAD", original))
	);
}

/**
 * The original against itself, once a case, for every version measured from it: how far chance alone moves it; of what
 * confirms a version, on that. From the first case with two replays of it (runs-cases-waves#D26).
 */
export function selfCheckIn(
	records: Records,
	experiment: ExperimentRecord,
	isConfirming = false,
): Sides[] {
	const original = originalIn(records, experiment);
	const byCase = Map.groupBy(
		samplesOf(records, experiment.n, original),
		({ caseName }) => caseName,
	);
	const asked = (isConfirming ? confirmingOn : wantedOf)(
		experiment.setup,
		original,
	);
	return [...byCase].some(
		([name, its]) => (asked.get(name) ?? 0) > 1 && its.length > 1,
	)
		? [{ a: original, b: original, isConfirming }]
		: [];
}

export const rubricOfFile = (read: ExperimentFile, at: Date): Rubric => ({
	criteria: questionsOf(read),
	at: at.toISOString(),
});

/** S20.2: its experiment over, its versions' servers have no next line to stay up for; one still at work stops its own. */
export async function stopKeptServers(
	context: VerbContext<Records>,
): Promise<void> {
	if (!Work.isServing(context.records))
		await Versions.stop(Versions.at(context), "all").catch(() => []);
}

/** The original as that commit. The experiment that ran here ends first: one that runs is measured from its own original. */
export async function measuredFrom(
	context: VerbContext<Records>,
	ref: string,
	but?: number,
): Promise<VersionRecord> {
	const { experiments } = context.records;
	const running = experiments.running();
	if (running && running.n !== but) {
		experiments.state(running.n, "ended");
		await stopKeptServers(context);
	}
	const pinned = await Versions.pinOriginal(Versions.at(context), ref);
	Work.goesOn();
	return pinned;
}

/**
 * V5-m13: questions whose readers alone changed and that ask the judges nothing again of the kept replays are the same
 * questions: no new set, so no change of the questions counts against a result. A check changed is never: it is no
 * judgment, its results are counted again whatever the judges are asked.
 */
function isReadingTheSame(
	context: VerbContext<Records>,
	held: ExperimentRecord,
	rubric: ExperimentSetup["rubric"],
	references: Plan["references"],
): boolean {
	const { records } = context;
	const changes =
		rubricsOf({ ...held.setup, rubrics: [held.setup.rubric, rubric] }).at(-1)
			?.changes ?? [];
	if (!changes.every(({ what }) => what === "reader changed")) return false;
	const asNow = { ...held, setup: { ...held.setup, rubric } };
	const judged = judgedOf(records, asNow, references);
	const original = originalIn(records, held);
	return [
		...selfCheckIn(records, held),
		...held.setup.versions
			.filter((name) => name !== original && judged.samplesOf(name).length)
			.map((name) => ({ a: referenceOf(records, held, name), b: name })),
	]
		.flatMap((each) => Compare.notCountedNow({ records }, judged, each))
		.every(({ asked }) => asked === 0);
}

/** The file taken by the experiment it is of: the questions it changes. Before any version was tried a rubric is reworked in place: no version of it is kept, and what was judged on the one before is set aside. */
export function fileTaken(
	context: VerbContext<Records>,
	held: ExperimentRecord,
	{
		path,
		read,
		references,
		fills,
	}: Pick<Plan, "path" | "read" | "references" | "fills">,
): { experiment: ExperimentRecord; changes: RubricChange[] } {
	const { records } = context;
	const { n, setup } = held;
	const rubric = rubricOfFile(read, context.clock());
	const isSame =
		Bun.deepEquals(
			JSON.parse(JSON.stringify(rubric.criteria)),
			setup.rubric.criteria,
		) || isReadingTheSame(context, held, rubric, references);
	// the first questions change none: they were there before any was judged
	const before = (setup.rubrics ?? [setup.rubric]).filter(
		({ criteria }) => criteria.length,
	);
	const { rubrics: _, ...first } = setup;
	const taken: ExperimentSetup =
		!isSame && isOriginalAlone(setup)
			? {
					...first,
					file: { path, read },
					rubric,
					startedOver: comparisonsSetAside(records, held),
				}
			: {
					...setup,
					file: { path, read },
					...(isSame ? {} : { rubric, rubrics: [...before, rubric] }),
				};
	casesKept(records, fills);
	records.experiments.setup(n, taken);
	records.experiments.question(n, read.see);
	return {
		experiment: records.experiments.get(n) as ExperimentRecord,
		changes: isSame
			? []
			: (rubricsOf({ ...taken, rubrics: [...before, rubric] }).at(-1)
					?.changes ?? []),
	};
}

/** The same experiment again: running, measured from its own original, which another may have moved since. */
export async function takenAgain(
	context: VerbContext<Records>,
	held: ExperimentRecord,
	plan: Pick<Plan, "path" | "read" | "references" | "fills">,
): Promise<{ experiment: ExperimentRecord; changes: RubricChange[] }> {
	await reopened(context, held);
	return fileTaken(context, held, plan);
}

/** An experiment goes on, ended or not. */
export async function reopened(
	context: VerbContext<Records>,
	{ n, setup }: ExperimentRecord,
): Promise<ExperimentRecord> {
	const { experiments } = context.records;
	await measuredFrom(context, setup.original, n);
	if (experiments.running()?.n !== n) experiments.state(n, "running");
	return experiments.get(n) as ExperimentRecord;
}
