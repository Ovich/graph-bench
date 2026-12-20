// An experiment as it stands: its file's lines, its cases on either side, what its replays cost.
// One runs at a time. An experiment from before the file is read, never run again.
import {
	CONFIDENCE,
	type ExperimentState,
	keepsOf,
	leastCasesAt,
	type StepName,
	tuningConfidence,
} from "@graph-bench/contracts";
import { Cases } from "../cases";
import type { JudgedExperiment } from "../compare";
import { plural } from "../lib/plural";
import type {
	ExperimentRecord,
	ExperimentSetup,
	Records,
	SampleRecord,
} from "../records";
import { rubricsOf } from "./rubric-history";

export const experimentAddress = (n: number): string => `exp:${n}`;

/** The prefix of every sample replayed under the experiment: `exp:<n>/`. */
export const ownPrefix = (n: number): string => `${experimentAddress(n)}/`;

/** An experiment made of a file, as only those run. */
export type FiledExperiment = ExperimentRecord & {
	setup: ExperimentSetup & {
		file: NonNullable<ExperimentSetup["file"]>;
		cases: { tuning: string[]; test?: string[] };
		versions: string[];
		rubric: NonNullable<ExperimentSetup["rubric"]>;
		replays: number;
	};
};

export const isFiled = (
	experiment: ExperimentRecord | undefined,
): experiment is FiledExperiment => experiment?.setup.file !== undefined;

export function runningExperiment(
	records: Records,
): FiledExperiment | undefined {
	const open = records.experiments.open();
	return isFiled(open) ? open : undefined;
}

/** The version the others are measured from. */
export const originalIn = (
	records: Records,
	{ setup }: Pick<ExperimentRecord, "setup">,
): string =>
	(setup.versions ?? []).find((name) => records.versions.get(name)?.original) ??
	"original";

/** The chances a version had to read better by luck: `2 versions and 1 change of the questions`. */
export function triedText({ setup }: FiledExperiment): string {
	const changes = rubricsOf(setup).length - 1;
	return [
		plural(setup.versions.length - 1, "version"),
		...(changes ? [`${plural(changes, "change")} of the questions`] : []),
	].join(" and ");
}

/** The experiment a version was tried in, from before the file too: the running one, else the newest that holds it. */
export function experimentOfVersion(
	records: Records,
	version: string,
): ExperimentRecord | undefined {
	const holds = (each: ExperimentRecord) =>
		each.setup.versions?.includes(version) ||
		samplesOf(records, each.n, version).length > 0;
	const running = runningExperiment(records);
	if (running && holds(running)) return running;
	const all = records.experiments.list();
	return all.filter(isFiled).find(holds) ?? all.find(holds);
}

/** The newest experiment, ended or not, of the file at this path. */
export function experimentOfFile(
	records: Records,
	path: string,
): FiledExperiment | undefined {
	const found = records.experiments
		.list()
		.find(({ setup }) => setup.file?.path === path);
	return isFiled(found) ? found : undefined;
}

export const stepText = ({ graph, step }: StepName) => `${graph}/${step}`;

/** What its own replays cost, and how many it holds of its own and reused. */
function spendOf(records: Records, { n }: ExperimentRecord) {
	const held = records.experiments.held(n);
	const own = records.samples.headsNamed(
		held
			.map((each) => each.sampleId)
			.filter((id) => id.startsWith(ownPrefix(n))),
	);
	return {
		spent: own.reduce((sum, each) => sum + each.cost, 0),
		samples: { own: own.length, reused: held.length - own.length },
	};
}

export function stateOf(
	records: Records,
	experiment: ExperimentRecord,
): ExperimentState {
	const { n, setup } = experiment;
	const { file, cases, versions = [] } = setup;
	const onFresh = new Set(
		records.comparisons
			.of(n)
			.flatMap((each) => (each.setup.set === "fresh" ? [each.n] : [])),
	);
	const decisions = records.decisions.of(n).map((each) => ({
		...each,
		...(onFresh.has(each.comparison ?? 0) ? { onTuning: true as const } : {}),
	}));
	const tried = versions.filter(
		(name) => !records.versions.get(name)?.original,
	).length;
	const counted = (
		set: string | readonly string[] | undefined,
		confidence: number,
	) => ({
		...Cases.countedOf(Cases.inSet(records, set)),
		needed: leastCasesAt(confidence),
	});
	return {
		n,
		address: experimentAddress(n),
		question: experiment.question,
		...(experiment.why ? { why: experiment.why } : {}),
		phase: file && experiment.state === "running" ? "running" : "ended",
		opened: experiment.opened,
		...(experiment.ended ? { ended: experiment.ended } : {}),
		...(file
			? {
					workOn: stepText(file.read.workOn),
					...(file.read.final ? { final: stepText(file.read.final) } : {}),
					...(file.read.goodEnough ? { goodEnough: file.read.goodEnough } : {}),
					by: file.read.by,
					disputed: file.read.disputed,
				}
			: {}),
		...(cases
			? {
					cases: {
						tuning: counted(
							cases.tuning,
							tuningConfidence(cases.test !== undefined, tried),
						),
						...(cases.test ? { test: counted(cases.test, CONFIDENCE) } : {}),
					},
				}
			: {}),
		...(versions.length
			? {
					versions: versions.map((name) => {
						const version = records.versions.get(name);
						return {
							name,
							commit: version?.commit ?? "",
							original: version?.original ?? false,
						};
					}),
				}
			: {}),
		...(setup.rubric ? { rubric: setup.rubric } : {}),
		rubrics: rubricsOf(setup),
		...spendOf(records, experiment),
		decisions,
		keeps: keepsOf(decisions),
	};
}

/** Experiment `n`'s samples on one version, those reused from another experiment included; those made to confirm it apart. */
export function samplesOf(
	records: Records,
	n: number,
	version: string,
	isFresh = false,
): SampleRecord[] {
	const fresh = new Set(records.experiments.get(n)?.setup.fresh);
	return records.experiments
		.held(n)
		.filter(
			(each) =>
				each.version === version && fresh.has(each.sampleId) === isFresh,
		)
		.flatMap((each) => {
			const sample = records.samples.get(each.sampleId);
			return sample && !sample.aside ? [sample] : [];
		});
}

/** The experiment as compare/ is handed it; `references` as its file holds them now. */
export function judgedOf(
	records: Records,
	{ n, setup }: FiledExperiment,
	references?: Record<string, unknown>,
): JudgedExperiment {
	return {
		n,
		criteria: setup.rubric.criteria,
		rubric: rubricsOf(setup).length,
		versions: setup.versions.map((name) => ({
			name,
			...(records.versions.get(name)?.original ? { original: true } : {}),
		})),
		cases: setup.cases,
		...(references ? { references } : {}),
		replays: setup.replays,
		samplesOf: (version, isFresh) => samplesOf(records, n, version, isFresh),
	};
}
