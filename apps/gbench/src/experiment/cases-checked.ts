// What a line's cases ask of the experiment's file before anything is sent (runs-cases-waves#D3): the steps their replays run
// for real, the models they called, the store they read. Then what is told of those the experiment had not met: what a
// replay of them lacks, the commit they were played on, the questions that find nothing in what they gave.
import { existsSync, readFileSync } from "node:fs";
import type { ExperimentFile, StepName } from "@graph-bench/contracts";
import { Calls } from "../calls";
import { Cases } from "../cases";
import { Compare } from "../compare";
import { plural } from "../lib/plural";
import type { VerbContext } from "../lib/verb-handler";
import type {
	CaseRecord,
	ExperimentRecord,
	Records,
	SampleRecord,
	ScriptPlaces,
} from "../records";
import { casesFoundOf, playedElsewhereText } from "./cases-picked";
import { Faults, faultyFile } from "./file-faults";
import { linesOf } from "./file-lines";
import { questionsOf } from "./final-step";
import { referencesNow } from "./plan";
import { scriptPlacesOf } from "./question-programs";
import { recordedSamples, stepsBetween } from "./recorded-steps";
import { isAgreed } from "./replays";
import { shortList } from "./short-list";
import { Stopped } from "./stopped";
import { emptyStoreRefusal } from "./store-plan";
import { casesDrawn } from "./waves";

/** The cases a line asks for, kept from here on with their seeds; refused where a replay of them would do what nobody agreed to. */
export function casesChecked(
	context: Pick<VerbContext<Records>, "records" | "folder" | "notes">,
	experiment: ExperimentRecord,
	names: readonly string[],
): void {
	const { records, folder } = context;
	const { path, read } = experiment.setup.file;
	const isHeld = names.every((name) => records.cases.get(name));
	const found = isHeld ? undefined : casesFoundOf(context, experiment, names);
	const byName = new Map(found?.cases.map((each) => [each.name, each]));
	const cases = names.flatMap(
		(name) => records.cases.get(name) ?? byName.get(name) ?? [],
	);
	const text = existsSync(path) ? readFileSync(path, "utf8") : "";
	const faults = new Faults(read, linesOf(text), []);
	runFaults(faults, read, cases, found?.outside ?? [], records);
	faults.atIf("work_on", emptyStoreRefusal(cases, folder));
	if (faults.faults.length) {
		const { refused, next } = faultyFile(path, faults.faults);
		throw new Stopped(refused, next);
	}
	Cases.pinned(records, cases);
	const met = new Set(casesDrawn(experiment.setup));
	const isNew = ({ name }: CaseRecord) => !met.has(name);
	context.notes?.push(
		...(found?.told ?? []),
		...toldOf(records, experiment, cases.filter(isNew)),
	);
}

/** What is worth knowing of the cases the experiment meets now, a line each; nothing of those it had met. */
function toldOf(
	records: Records,
	experiment: ExperimentRecord,
	cases: readonly CaseRecord[],
): string[] {
	if (!cases.length) return [];
	const { path, read } = experiment.setup.file;
	const places = scriptPlacesOf(records, path);
	const references = referencesNow(path, read);
	const elsewhere = playedElsewhereText(records, experiment, cases);
	return [
		...(elsewhere ? [elsewhere] : []),
		...referenceLines(read, cases, references, places),
		...triedLines(
			read,
			recordedSamples(read, cases, records),
			places,
			references,
		),
	];
}

/** What replaying these cases runs for real, each step said safe, and the models it would pay for, each agreed to. */
function runFaults(
	found: Faults,
	read: ExperimentFile,
	cases: readonly CaseRecord[],
	outside: readonly string[],
	records: Records,
): void {
	const { workOn, final, mayPayFor } = read;
	const { step } = workOn;
	const runs = cases.flatMap(
		({ graph, sourceRun }) =>
			records.runs.get({ graphId: graph, name: sourceRun }) ?? [],
	);
	const through = ({ step: to }: StepName) =>
		step
			? runs.flatMap(
					(run) => stepsBetween(records.state.tasksOf(run), step, to) ?? [],
				)
			: [];
	const steps = new Set(
		step ? [step, ...(final ? through(final) : [])] : [workOn.graph],
	);
	safeToReplayFaults(found, read, steps, outside);
	const models = new Set(
		runs.flatMap((run) =>
			Calls.read(records, run).flatMap(({ record }) =>
				record.kind === "model" &&
				record.model &&
				(!step || steps.has(record.node))
					? [record.model]
					: [],
			),
		),
	);
	const unagreed = [...models].filter((model) => !isAgreed(model, mayPayFor));
	if (unagreed.length)
		found.at(
			"may pay for",
			`${[...steps].join(", ")} called ${unagreed.join(", ")}: list ${unagreed.length === 1 ? "it" : "them"} if replays may`,
		);
}

/**
 * The steps a replay runs for real, each said safe; a whole graph's, every one, `all` (its store is private), with the
 * outside traffic its kept runs showed named (CLI decision 5).
 */
function safeToReplayFaults(
	found: Faults,
	{ workOn, safeToReplay }: ExperimentFile,
	steps: ReadonlySet<string>,
	outside: readonly string[],
): void {
	if (!workOn.step) {
		if (safeToReplay !== "all")
			found.at(
				"safe to replay",
				`all, once replaying ${workOn.graph} writes and sends nothing for real but to its store, which is private${outside.length ? `; its recorded runs reached outside: ${outside.join(", ")}` : ""}`,
			);
		return;
	}
	if (safeToReplay === "all") {
		found.at("safe to replay", "all is a whole graph's: list the steps");
		return;
	}
	const unsafe = [...steps].filter((step) => !safeToReplay.includes(step));
	if (unsafe.length)
		found.at(
			"safe to replay",
			`${unsafe.join(", ")} ${unsafe.length === 1 ? "runs" : "run"} at every replay: list ${unsafe.length === 1 ? "it" : "them"} once ${unsafe.length === 1 ? "it writes and sends" : "they write and send"} nothing for real`,
		);
}

/** What the references leave out, told and never refused: the cases they do not cover, and that no check reads them. */
function referenceLines(
	read: ExperimentFile,
	cases: readonly CaseRecord[],
	references: Record<string, unknown> | undefined,
	places: ScriptPlaces,
): string[] {
	if (!references) return [];
	const bare = cases
		.map(({ name }) => name)
		.filter((name) => !(name in references));
	const isRead = questionsOf(read).some(
		({ check }) => check && Compare.readsReferences(places, check),
	);
	return [
		`${read.references}: ${cases.length - bare.length} of ${plural(cases.length, "case")} covered${bare.length ? `, not ${shortList(bare)}` : ""}${isRead ? "" : "; no check here reads it"}`,
	];
}

/**
 * Each reader and each check run on the outputs recorded of these cases, free: where one gives nothing is told before the
 * replays are paid for, never refused, as they may give what the recording lacks (T70, runs-cases-waves#D11).
 */
function triedLines(
	read: ExperimentFile,
	samples: readonly SampleRecord[],
	places: ScriptPlaces,
	references: Record<string, unknown> | undefined,
): string[] {
	const seen = new Set<string>();
	return questionsOf(read).flatMap((question) => {
		const { check, reader, nodes } = question;
		// questions read the same way give the same: told once
		const key = check ?? `${reader ?? ""}\n${nodes}`;
		// a check of what the references say has nothing to say where they say nothing: told with the references
		const isOnReferences =
			check !== undefined && Compare.readsReferences(places, check);
		// a whole graph's reader or check is run on every case: what it reads may be the store alone (T70)
		const isRunOnEvery = !read.workOn.step && Boolean(check || reader);
		const own = samples.filter(
			({ caseName, nodes: there }) =>
				(isRunOnEvery || there.some(({ node }) => nodes.includes(node))) &&
				(!isOnReferences || (references && caseName in references)),
		);
		if (seen.has(key) || !own.length) return [];
		seen.add(key);
		// T49: a whole graph's output can be far larger than a step's: its size said, warned over what a judge reads whole
		const size = read.workOn.step
			? []
			: [Compare.readSizeText(places, question, own) ?? []].flat();
		const without = Compare.givesOn(places, question, own, references);
		const [first] = without;
		if (!first) return size;
		const what = check
			? `check ${check}`
			: reader
				? `reader ${reader}`
				: `${nodes}'s output`;
		const gives = check || reader ? "gives nothing" : "holds nothing to judge";
		// a whole graph's recorded run may lack what its replays give (an app's keeps no final state): told, never refused
		const isFinalUnkept =
			!read.workOn.step &&
			!own.some(({ nodes: there }) => there.some((each) => each.isFinalState));
		const finalOnReplays = isFinalUnkept
			? `; final state checked on replays only`
			: "";
		// T130: a run that wrote only what its seed already held changed nothing: said for what it is, never "gives nothing"
		const rewroteOnly = new Set(
			own
				.filter(
					({ store, nodes: there }) =>
						store &&
						!store.changes.length &&
						store.ops.some(({ op }) => op === "put" || op === "delete") &&
						// a run with its output kept (T134) gave the reader that too: not the store's doing
						!there.some((each) => each.isFinalState),
				)
				.map(({ caseName }) => caseName),
		);
		const rewrote = without.filter((each) => rewroteOnly.has(each.case));
		const rest = without.filter((each) => !rewroteOnly.has(each.case));
		return [
			...size,
			...(rest[0]
				? [
						`${what} ${gives} on ${rest.length} of ${own.length} as recorded: ${shortList(rest.map((each) => each.case))} (${rest[0].why})${finalOnReplays}`,
					]
				: []),
			...(rewrote.length
				? [
						`${what}: ${shortList(rewrote.map((each) => each.case))} wrote only what its seed already held, on ${rewrote.length} of ${own.length} as recorded${finalOnReplays}`,
					]
				: []),
		];
	});
}
