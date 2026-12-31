// An experiment as it stands: its file's lines, its cases, what its replays cost. One runs at a time.

import type { ExperimentState, WorkOn } from "@graph-bench/contracts";
import type { CalibratedExperiment, JudgedExperiment } from "../../compare";
import type {
	CaseRecord,
	ExperimentRecord,
	RecordsReader,
	SampleRecord,
} from "../../records/reader";
import { rubricsOf } from "./rubric-history";
import {
	addedByWave,
	confirmedByWave,
	confirmingOn,
	pickedOf,
	wantedOf,
	wavesAsShown,
} from "./waves";

export const experimentAddress = (n: number): string => `exp:${n}`;

/** The prefix of every sample replayed under the experiment: `exp:<n>/`. */
export const ownPrefix = (n: number): string => `${experimentAddress(n)}/`;

/** The version the others are measured from. */
export const originalIn = (
	records: RecordsReader,
	{ setup }: Pick<ExperimentRecord, "setup">,
): string =>
	setup.versions.find((name) => records.versions.get(name)?.original) ??
	"original";

/** What a version is judged against: the original, or the version its last `try` named. */
export const referenceOf = (
	records: RecordsReader,
	experiment: Pick<ExperimentRecord, "setup">,
	version: string,
): string =>
	experiment.setup.asked?.[version]?.against ?? originalIn(records, experiment);

/** The experiment a version was tried in: the running one, else the newest that holds it. */
export function experimentOfVersion(
	records: RecordsReader,
	version: string,
): ExperimentRecord | undefined {
	const holds = (each: ExperimentRecord) =>
		each.setup.versions.includes(version) ||
		samplesOf(records, each.n, version).length > 0;
	const running = records.experiments.running();
	return running && holds(running)
		? running
		: records.experiments.list().find(holds);
}

/** The newest experiment, ended or not, of the file at this path. */
export const experimentOfFile = (
	records: RecordsReader,
	path: string,
): ExperimentRecord | undefined =>
	records.experiments.list().find(({ setup }) => setup.file.path === path);

/** <graph>/<step>; a whole graph, <graph>. */
export const stepText = ({ graph, step }: WorkOn) =>
	step ? `${graph}/${step}` : graph;

/** What its own replays cost, and how many it holds of its own and reused. */
function spendOf(records: RecordsReader, { n }: ExperimentRecord) {
	const held = records.experiments.heldEver(n);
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
	records: RecordsReader,
	experiment: ExperimentRecord,
): ExperimentState {
	const { n, setup } = experiment;
	const { versions } = setup;
	const { read } = setup.file;
	return {
		n,
		address: experimentAddress(n),
		question: experiment.question,
		phase: experiment.state,
		opened: experiment.opened,
		...(experiment.ended ? { ended: experiment.ended } : {}),
		workOn: stepText(read.workOn),
		...(read.final ? { final: stepText(read.final) } : {}),
		...(read.goodEnough ? { goodEnough: read.goodEnough } : {}),
		by: read.by,
		disputed: read.disputed,
		versions: versions.map((name) => {
			const { commit = "", original = false } =
				records.versions.get(name) ?? {};
			// what is pinned now may be another experiment's
			return {
				name,
				commit: original ? setup.original : commit,
				original,
			};
		}),
		rubric: setup.rubric,
		rubrics: rubricsOf(setup),
		...spendOf(records, experiment),
		decisions: records.decisions.of(n),
	};
}

/** Experiment `n`'s samples on one version, those reused from another experiment included. */
export function samplesOf(
	records: RecordsReader,
	n: number,
	version: string,
	/** One case's alone. */
	caseName?: string,
): SampleRecord[] {
	return records.experiments
		.held(n)
		.filter(
			(each) =>
				each.version === version &&
				(caseName === undefined || each.caseName === caseName),
		)
		.flatMap((each) => {
			const sample = records.samples.get(each.sampleId);
			return sample ? [sample] : [];
		});
}

/** A version's comparisons with what it is judged against on the cases worked on, oldest first. */
export const comparisonsOf = (
	records: RecordsReader,
	experiment: Pick<ExperimentRecord, "n" | "setup">,
	version: string,
) => {
	const reference = referenceOf(records, experiment, version);
	return records.comparisons
		.of(experiment.n)
		.filter(
			({ setup }) =>
				setup.b === version && !setup.isConfirming && setup.a === reference,
		);
};

/** The questions a version's results were last judged on, by their number; none while it has none. */
export const judgedOnOf = (
	records: RecordsReader,
	experiment: ExperimentRecord,
	version: string,
): number | undefined =>
	comparisonsOf(records, experiment, version).at(-1)?.setup.rubric;

/** The experiment as compare/ is handed it; `references` as its file holds them now. */
export function judgedOf(
	records: RecordsReader,
	{ n, setup }: ExperimentRecord,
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
		askedOn: (version, { b, isConfirming }) =>
			isConfirming ? confirmingOn(setup, b) : wantedOf(setup, version),
		askedByWave: ({ b, isConfirming }) =>
			wavesAsShown(
				setup,
				isConfirming ? confirmedByWave(setup, b) : addedByWave(setup, b),
			),
		pickedBy: (version) => pickedOf(setup, version),
		...(references ? { references } : {}),
		samplesOf: (version) => samplesOf(records, n, version),
	};
}

/**
 * X-1: the commit an experiment is measured from, and the commits of the original's replays each version was judged
 * against in it: one, its pin, unless baselines were mixed.
 */
export function originalsOf(
	records: RecordsReader,
	experiment: ExperimentRecord,
): { original: string; judgedAgainst: Record<string, string[]> } {
	const { n, setup } = experiment;
	const original = originalIn(records, experiment);
	const commits = [
		...new Set(samplesOf(records, n, original).map(({ commit }) => commit)),
	];
	const judged = setup.versions.filter((name) => name !== original);
	return {
		original: setup.original,
		judgedAgainst: Object.fromEntries(judged.map((name) => [name, commits])),
	};
}

export const runAddressOf = ({
	graph,
	sourceRun,
}: Pick<CaseRecord, "graph" | "sourceRun">): string => `${graph}/${sourceRun}`;

/** An experiment as the labels' side reads it. */
export const calibratedOf = ({
	n,
	setup,
}: ExperimentRecord): CalibratedExperiment => ({
	n,
	rubric: setup.rubric,
});
