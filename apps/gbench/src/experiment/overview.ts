// The experiments as the page and the index list them: each with its versions, their results against the original, how far
// the one under way is, and its best version so far. Worked out from the records alone: no reader, judge or git runs here.
import {
	type ExperimentLine,
	type ExperimentState,
	type ExperimentsOverview,
	type OverviewComparison,
	type OverviewExperiment,
	type OverviewVersion,
	standingWordOf,
	type VersionProgress,
} from "@graph-bench/contracts";
import { Compare } from "../compare";
import type { ComparisonRecord, ExperimentRecord, Records } from "../records";
import { stateOf } from "./experiment-state";
import { heldReplays } from "./held-replays";
import { RATE_LIMIT_WAITING } from "./rate-limit-room";
import { setupsOf } from "./setups";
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
		verdicts: verdicts.map(({ reading, grader, answered, ...each }) =>
			// half its answers are no result
			answered.count < answered.of
				? { reading, grader, standing: "not judged yet" }
				: {
						reading,
						grader,
						standing: each.standing,
						n: each.n,
						moved: each.moved,
						...(each.winRate ? { winRate: each.winRate } : {}),
						...(each.difference ? { difference: each.difference } : {}),
						...(each.guardrail ? { guardrail: each.guardrail } : {}),
						...(each.spread ? { spread: each.spread } : {}),
						...(each.withinSpread ? { withinSpread: each.withinSpread } : {}),
					},
		),
	};
}

/** A version's newest comparison with the original on the cases worked on: under the questions in force, else as it last was. */
function resultOf(
	comparisons: readonly ComparisonRecord[],
	{ versions, rubrics }: ExperimentState,
	version: string,
): ComparisonRecord | undefined {
	const original = versions.find((each) => each.original)?.name;
	const its = comparisons.filter(
		({ setup }) => setup.a === original && setup.b === version && !setup.set,
	);
	return (
		its.findLast(({ setup }) => setup.rubric === rubrics.length) ?? its.at(-1)
	);
}

/** How far the line under way is on a version: its replays, then its judges, then the same on what confirms it. */
function progressOf(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
	its: readonly ComparisonRecord[],
): VersionProgress | undefined {
	const { cases, replays } = experiment.setup;
	const [named = ""] = Work.doing(records).split(": ");
	const isNamed = named.split(", ").includes(version);
	const isWaiting = Work.doing(records).includes(RATE_LIMIT_WAITING);
	const replaysIn = (
		set: readonly string[],
		isFresh = false,
	): VersionProgress => {
		const names = new Set(set);
		const done = heldReplays(records, experiment, isFresh).filter(
			(each) => each.version === version && names.has(each.caseName),
		).length;
		return {
			doing: isWaiting ? "waiting on the rate limit" : "replaying",
			done,
			of: names.size * replays,
		};
	};
	const judgesIn = ({ n }: ComparisonRecord): VersionProgress => {
		const files = Compare.stateOf(records, n)?.files ?? [];
		return {
			doing: "judging",
			done: files.reduce((sum, file) => sum + file.answered, 0),
			of: files.reduce((sum, file) => sum + file.items, 0),
		};
	};
	const isLeft = ({ done, of }: VersionProgress) => done < of;
	const worked = replaysIn(cases.tuning);
	// all in, they stand until its judges are asked
	if (isNamed && (isLeft(worked) || !its.length)) return worked;
	// those it is judged in are drawn together, against the original and the version it was made from: one count
	const before = Work.before(records);
	const all = its
		.map((each) => ({ ...judgesIn(each), isNew: each.n > before }))
		.filter((each) => each.isNew || isLeft(each));
	const judging: VersionProgress = {
		doing: "judging",
		done: all.reduce((sum, { done }) => sum + done, 0),
		of: all.reduce((sum, { of }) => sum + of, 0),
	};
	if (isLeft(judging)) return judging;
	if (!isNamed) return undefined;
	// what confirms it is replayed by `finish` alone: no other line has any of these in
	const confirming = cases.test
		? replaysIn(cases.test)
		: replaysIn(cases.tuning, true);
	return confirming.done && isLeft(confirming) ? confirming : undefined;
}

/** What `finish` last found of a version. */
function decidedOn(
	{ decisions }: ExperimentState,
	version: string,
): OverviewVersion["decided"] {
	const last = decisions.findLast((each) => each.version === version);
	return last && { kind: last.kind, reason: last.reason };
}

/**
 * What ended it: `finish`, or `start` with another experiment. The line that did answered right after; before it has, an
 * experiment opened since says it was `start`.
 */
function endedAs(
	records: Records,
	{ n, ended }: ExperimentState,
): ExperimentLine["ended"] {
	if (!ended) return undefined;
	const by =
		records.activity.firstVerbSince(ended, ["start", "finish"]) ??
		(records.experiments.list().some((each) => each.n > n)
			? "start"
			: "finish");
	return by === "finish" ? "finished" : "stopped";
}

/**
 * The version confirmed, else the one better on most questions to improve, those it is worse on taken off; the newest of
 * two alike.
 * Each by its last comparison judged whole, up to that one: half a version's answers make none the best.
 */
function bestOf(
	versions: readonly OverviewVersion[],
	comparisons: readonly OverviewComparison[],
	questions: ExperimentState["rubric"]["criteria"],
	upTo: number,
): ExperimentLine["best"] {
	const original = versions.find((each) => each.original)?.name;
	const read = versions.flatMap(({ name, result, decided, setAside }) => {
		if (setAside) return [];
		const whole = comparisons.filter(
			({ n, a, b, set, verdicts }) =>
				n <= upTo &&
				a === original &&
				b === name &&
				!set &&
				verdicts.every(({ standing }) => standing !== "not judged yet"),
		);
		const { verdicts = [] } =
			whole.find(({ n }) => n === result) ?? whole[0] ?? {};
		const results = verdicts.flatMap((each) => {
			const standing = standingWordOf(each);
			const asked = questions.find(({ name }) => name === each.reading);
			return standing === "better" || standing === "worse"
				? [
						{
							criterion: each.reading,
							standing,
							...(asked
								? {
										asked: {
											asks: asked.asks,
											grader: asked.grader,
											...(asked.check ? { check: asked.check } : {}),
										},
									}
								: {}),
						},
					]
				: [];
		});
		// T51: better only on a question to improve; one that must not get worse never makes a version the best
		const better = results.filter(
			(each) =>
				each.standing === "better" &&
				!questions.find(({ name }) => name === each.criterion)?.guardrail,
		).length;
		return better || decided?.kind === "confirmed"
			? [
					{
						version: name,
						results,
						isConfirmed: decided?.kind === "confirmed",
						score: 2 * better - results.length,
					},
				]
			: [];
	});
	const best =
		read.findLast((each) => each.isConfirmed) ??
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
		heldReplays(records, record).map(({ version }) => version),
	);
	const versions = state.versions.map(
		({ name, original, commit, setAside }): OverviewVersion => {
			const result = resultOf(drawn, state, name);
			const isUnjudged = comparisons
				.filter(({ b }) => b === name)
				.every(({ verdicts }) =>
					verdicts.every(({ standing }) => standing === "not judged yet"),
				);
			const why = records.versions.get(name)?.why;
			const decided = decidedOn(state, name);
			const progress =
				isUnderway &&
				progressOf(
					records,
					record,
					name,
					drawn.filter(({ setup }) => setup.b === name),
				);
			return {
				name,
				original,
				commit,
				...(why ? { why } : {}),
				...(result ? { result: result.n } : {}),
				...(isUnjudged && !original && (replayed.has(name) || progress)
					? { unjudged: true as const }
					: {}),
				...(decided ? { decided } : {}),
				...(progress ? { progress } : {}),
				...(setAside ? { setAside } : {}),
			};
		},
	);
	const atWork = versions.findLast((each) => each.progress);
	// what is under way changes the best once it is done, never on the way
	const best = bestOf(
		versions,
		comparisons,
		state.rubric.criteria,
		atWork ? Work.before(records) : Number.POSITIVE_INFINITY,
	);
	const ended = endedAs(records, state);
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
		...(ended ? { ended } : {}),
		...(best ? { best } : {}),
		...(atWork?.progress
			? { doing: { ...atWork.progress, on: atWork.why ?? atWork.name } }
			: {}),
		step: state.workOn,
		...(state.final ? { final: state.final } : {}),
		cases: state.cases.tuning.count + (state.cases.test?.count ?? 0),
		heldBack: state.cases.test?.count ?? 0,
		spent: state.spent,
		questions: state.rubric.criteria,
		versions,
		comparisons,
		...(toLabel ? { toLabel } : {}),
	};
}

export const Overview = {
	of: (records: Records): ExperimentsOverview => {
		const setups = setupsOf(records);
		return {
			experiments: records.experiments
				.list()
				.map((each) => experimentShown(records, each))
				.sort((one, other) => other.n - one.n),
			...(setups.length ? { setups } : {}),
		};
	},
	/** Changes when what it says may have: the records, or what a line is doing. */
	markOf: (records: Records): string =>
		`${records.project.recordsFolder}\n${records.changeMark()}\n${Work.isUnderway(records)} ${Work.doing(records)}`,
	/** An experiment in its line alone. */
	lineOf: ({
		n,
		question,
		phase,
		at,
		ended,
		best,
		doing,
	}: OverviewExperiment): ExperimentLine => ({
		n,
		question,
		phase,
		at,
		...(ended ? { ended } : {}),
		...(best ? { best } : {}),
		...(doing ? { doing } : {}),
	}),
};
