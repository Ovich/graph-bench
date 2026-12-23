// An experiment as it stands: its file's lines, its cases on either side, what its replays cost. One runs at a time.
import {
	CONFIDENCE,
	type ExperimentState,
	leastCasesAt,
	tuningConfidence,
	type WorkOn,
} from "@graph-bench/contracts";
import { Cases } from "../cases";
import type { JudgedExperiment } from "../compare";
import { plural } from "../lib/plural";
import type {
	ComparisonRecord,
	ExperimentRecord,
	ExperimentSetup,
	Records,
	SampleRecord,
} from "../records";
import { rubricsOf } from "./rubric-history";

export const experimentAddress = (n: number): string => `exp:${n}`;

/** The prefix of every sample replayed under the experiment: `exp:<n>/`. */
export const ownPrefix = (n: number): string => `${experimentAddress(n)}/`;

/** The version the others are measured from. */
export const originalIn = (
	records: Records,
	{ setup }: Pick<ExperimentRecord, "setup">,
): string =>
	setup.versions.find((name) => records.versions.get(name)?.original) ??
	"original";

/** The cases worked on that a version was asked to run on: so many of the first ones, all of them when nobody said. */
export const casesAskedOf = (
	{ cases, asked }: Pick<ExperimentSetup, "cases" | "asked">,
	version: string,
): string[] => cases.tuning.slice(0, asked?.[version]?.cases);

/** The original is held to itself, one replay of a case beside another. */
const REPLAYS_HELD_TO_ITSELF = 2;

/** How many replays a case a version is brought to, `replays` asked: the original never fewer than it is held to itself by. */
export const replaysAskedOf = (
	records: Records,
	{ asked }: Pick<ExperimentSetup, "asked">,
	version: string,
	replays: number,
): number =>
	// an experiment started before counts were asked by version keeps those it has
	asked?.[version] && records.versions.get(version)?.original
		? Math.max(REPLAYS_HELD_TO_ITSELF, replays)
		: replays;

/** What a version is judged against: the original, or the version its last `try` named. */
export const referenceOf = (
	records: Records,
	experiment: Pick<ExperimentRecord, "setup">,
	version: string,
): string =>
	experiment.setup.asked?.[version]?.against ?? originalIn(records, experiment);

/** The chances a version had to read better by luck, as its bar counts them: `2 versions and 1 change of the questions`. */
export function triedText({
	tried,
	rubric,
}: Pick<ComparisonRecord["setup"], "tried" | "rubric">): string {
	const changes = rubric - 1;
	return [
		plural(tried, "version"),
		...(changes ? [`${plural(changes, "change")} of the questions`] : []),
	].join(" and ");
}

/** The experiment a version was tried in: the running one, else the newest that holds it. */
export function experimentOfVersion(
	records: Records,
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
	records: Records,
	path: string,
): ExperimentRecord | undefined =>
	records.experiments.list().find(({ setup }) => setup.file.path === path);

/** <graph>/<step>; a whole graph, <graph>. */
export const stepText = ({ graph, step }: WorkOn) =>
	step ? `${graph}/${step}` : graph;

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
	const { cases, versions } = setup;
	const { read } = setup.file;
	const tried = versions.filter(
		(name) => !records.versions.get(name)?.original,
	).length;
	const counted = (set: readonly string[], confidence: number) => ({
		...Cases.countedOf(Cases.named(records, set)),
		needed: leastCasesAt(confidence),
	});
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
		cases: {
			tuning: counted(
				cases.tuning,
				tuningConfidence(cases.test !== undefined, tried),
			),
			...(cases.test ? { test: counted(cases.test, CONFIDENCE) } : {}),
		},
		versions: versions.map((name) => {
			const { commit = "", original = false } =
				records.versions.get(name) ?? {};
			const on = setup.setAside?.includes(name)
				? comparisonsOf(records, experiment, name).at(-1)?.setup.rubric
				: null;
			// what is pinned now may be another experiment's
			return {
				name,
				commit: original ? setup.original : commit,
				original,
				...(on !== null ? { setAside: on ? { rubric: on } : {} } : {}),
			};
		}),
		rubric: setup.rubric,
		rubrics: rubricsOf(setup),
		...spendOf(records, experiment),
		decisions: records.decisions.of(n),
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
			return sample ? [sample] : [];
		});
}

/** A version's comparisons with what it is judged against on the cases worked on, oldest first. */
export const comparisonsOf = (
	records: Records,
	experiment: Pick<ExperimentRecord, "n" | "setup">,
	version: string,
) => {
	const reference = referenceOf(records, experiment, version);
	return records.comparisons
		.of(experiment.n)
		.filter(
			({ setup }) => setup.b === version && !setup.set && setup.a === reference,
		);
};

/** The experiment as compare/ is handed it; `references` as its file holds them now. */
export function judgedOf(
	records: Records,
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
		cases: setup.cases,
		casesAskedOf: (version) => casesAskedOf(setup, version),
		...(references ? { references } : {}),
		replays: setup.replays,
		samplesOf: (version, isFresh) => samplesOf(records, n, version, isFresh),
	};
}

/**
 * X-1: the commit an experiment is measured from, and the commits of the original's replays each version was judged
 * against in it: one, its pin, unless baselines were mixed.
 */
export function originalsOf(
	records: Records,
	experiment: ExperimentRecord,
): { original: string; judgedAgainst: Record<string, string[]> } {
	const { n, setup } = experiment;
	const original = originalIn(records, experiment);
	const commits = [
		...new Set(samplesOf(records, n, original).map(({ commit }) => commit)),
	];
	const judged = setup.versions.filter(
		(name) => name !== original && !setup.setAside?.includes(name),
	);
	return {
		original: setup.original,
		judgedAgainst: Object.fromEntries(judged.map((name) => [name, commits])),
	};
}
