// The experiments as the page and the index list them: each with its versions, their results against the original, how far
// the one under way is, and its best version so far. Worked out from the records alone: no reader, judge or git runs here.
import type {
	ExperimentLine,
	ExperimentState,
	ExperimentsOverview,
	OverviewComparison,
	OverviewExperiment,
	OverviewVersion,
	VersionProgress,
} from "@graph-bench/contracts";
import { Cases } from "../cases";
import { Compare } from "../compare";
import type { ComparisonRecord, ExperimentRecord, Records } from "../records";
import { stateOf } from "./experiment-state";
import { standingOf } from "./verdict";
import { Work } from "./work";

const isSelfCheck = ({ setup }: ComparisonRecord) => setup.a === setup.b;

function comparisonShown(
	records: Records,
	{ n, at, setup }: ComparisonRecord,
): OverviewComparison {
	const verdicts = Compare.stateOf(records, n)?.verdicts ?? [];
	return {
		n,
		at,
		a: setup.a,
		b: setup.b,
		...(setup.set ? { set: setup.set } : {}),
		verdicts: verdicts
			// a guardrail read on other steps is a reading of its own: a question has one mark
			.filter((each) => each.reading === each.criterion)
			.map((each) => ({
				criterion: each.criterion,
				grader: each.grader,
				standing: each.standing,
				...(each.winRate ? { winRate: each.winRate } : {}),
				...(each.difference ? { difference: each.difference } : {}),
				...(each.guardrail ? { guardrail: each.guardrail } : {}),
				...(each.olderRules ? { olderRules: each.olderRules } : {}),
			})),
	};
}

/** A version's newest comparison with the original on the cases worked on: under the questions in force, else as it last was. */
function resultOf(
	comparisons: readonly ComparisonRecord[],
	{ versions, rubrics }: ExperimentState,
	version: string,
): ComparisonRecord | undefined {
	const original = versions?.find((each) => each.original)?.name;
	const its = comparisons.filter(
		({ setup }) => setup.a === original && setup.b === version && !setup.set,
	);
	return (
		its.findLast(
			({ setup }) => (setup.rubric ?? 1) === (rubrics.length || 1),
		) ?? its.at(-1)
	);
}

/** How far the line under way is on a version: its replays first, then its judges. */
function progressOf(
	records: Records,
	{ n, setup }: ExperimentRecord,
	version: string,
	result: ComparisonRecord | undefined,
): VersionProgress | undefined {
	const [named = ""] = Work.doing(records).split(": ");
	const cases = new Set(
		Cases.inSet(records, setup.cases?.tuning).map(({ name }) => name),
	);
	const replays = cases.size * (setup.replays ?? 0);
	const held = records.experiments
		.held(n)
		.filter(
			(each) => each.version === version && cases.has(each.caseName),
		).length;
	if (named.split(", ").includes(version) && held < replays)
		return { doing: "replaying", done: held, of: replays };
	const files = (result && Compare.stateOf(records, result.n)?.files) ?? [];
	const [done, of] = [
		files.reduce((sum, file) => sum + file.answered, 0),
		files.reduce((sum, file) => sum + file.items, 0),
	];
	return done < of ? { doing: "judging", done, of } : undefined;
}

/** What is said of a version on the page: a go-on says nothing. */
function decidedOn(
	{ decisions }: ExperimentState,
	version: string,
): OverviewVersion["decided"] {
	const last = decisions.findLast((each) => each.version === version);
	return last && last.kind !== "continue"
		? {
				kind: last.kind,
				reason: last.reason,
				...(last.words ? { words: last.words } : {}),
			}
		: undefined;
}

/** The version kept, else the one better on most questions, those it is worse on taken off; the newest of two alike. */
function bestOf(
	versions: readonly OverviewVersion[],
	comparisons: readonly OverviewComparison[],
): ExperimentLine["best"] {
	const read = versions.flatMap(({ name, result, decided }) => {
		const verdicts =
			comparisons.find((each) => each.n === result)?.verdicts ?? [];
		const results = verdicts.flatMap((each) => {
			const standing = standingOf(each);
			return !each.olderRules && (standing === "better" || standing === "worse")
				? [{ criterion: each.criterion, standing }]
				: [];
		});
		const better = results.filter((each) => each.standing === "better").length;
		return better && decided?.kind !== "drop"
			? [
					{
						version: name,
						results,
						isKept: decided?.kind === "keep" || decided?.kind === "confirmed",
						score: 2 * better - results.length,
					},
				]
			: [];
	});
	const best =
		read.findLast((each) => each.isKept) ??
		read.reduce<(typeof read)[number] | undefined>(
			(most, each) => (most && most.score > each.score ? most : each),
			undefined,
		);
	return best && { version: best.version, results: best.results };
}

function experimentShown(
	records: Records,
	record: ExperimentRecord,
): OverviewExperiment {
	const state = stateOf(records, record);
	const drawn = records.comparisons
		.of(state.n)
		.filter((each) => !isSelfCheck(each));
	const comparisons = drawn
		.map((each) => comparisonShown(records, each))
		.sort((one, other) => other.n - one.n);
	const isUnderway = state.phase === "running" && Work.isUnderway(records);
	const replayed = new Set(
		records.experiments.held(state.n).map(({ version }) => version),
	);
	const versions = (state.versions ?? []).map(
		({ name, original, commit }): OverviewVersion => {
			const result = resultOf(drawn, state, name);
			const isUnjudged = comparisons
				.filter(({ b }) => b === name)
				.every(({ verdicts }) =>
					verdicts.every(({ standing }) => standing === "not judged yet"),
				);
			const why = records.versions.get(name)?.why;
			const decided = decidedOn(state, name);
			const progress = isUnderway && progressOf(records, record, name, result);
			return {
				name,
				original,
				commit,
				...(why ? { why } : {}),
				...(result ? { result: result.n } : {}),
				...(isUnjudged && !original && replayed.has(name)
					? { unjudged: true as const }
					: {}),
				...(decided ? { decided } : {}),
				...(progress ? { progress } : {}),
			};
		},
	);
	const [first] = Cases.inSet(records, record.setup.cases?.tuning);
	const step = state.workOn ?? (first && `${first.graph}/${first.node}`);
	const best = bestOf(versions, comparisons);
	const draw = records.calibrations.of(state.n).at(-1);
	const toLabel = (draw?.pairs ?? []).filter((pair) =>
		draw?.criteria.some((each) => pair.labels[each] === undefined),
	).length;
	return {
		n: state.n,
		question: state.question,
		phase: state.phase,
		at: [state.opened, state.ended ?? "", ...drawn.map(({ at }) => at)].reduce(
			(last, at) => (at > last ? at : last),
		),
		...(best ? { best } : {}),
		...(step ? { step } : {}),
		...(state.final ? { final: state.final } : {}),
		cases: (state.cases?.tuning.count ?? 0) + (state.cases?.test?.count ?? 0),
		spent: state.spent,
		questions: state.rubrics.at(-1)?.criteria ?? [],
		versions,
		comparisons,
		...(toLabel ? { toLabel } : {}),
	};
}

export const Overview = {
	of: (records: Records): ExperimentsOverview => ({
		experiments: records.experiments
			.list()
			.map((each) => experimentShown(records, each))
			.sort((one, other) => other.n - one.n),
	}),
	/** Changes when what it says may have: the records, or a line that started or ended. */
	markOf: (records: Records): string =>
		`${records.project.recordsFolder}\n${records.changeMark()}\n${Work.isUnderway(records)}`,
	/** An experiment in its line alone. */
	lineOf: ({
		n,
		question,
		phase,
		at,
		best,
	}: OverviewExperiment): ExperimentLine => ({
		n,
		question,
		phase,
		at,
		...(best ? { best } : {}),
	}),
};
