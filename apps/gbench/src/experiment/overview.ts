// The experiments as the page and the index list them: each with its versions, their results against the original, how far
// the one under way is (its stage, stage.ts), and its best version so far. Worked out from the records and what this
// process's line is doing now (line-queue.ts): no reader, judge or git runs here.
import {
	type ExperimentLine,
	type ExperimentStage,
	type ExperimentState,
	type ExperimentsOverview,
	type OverviewComparison,
	type OverviewExperiment,
	type OverviewVersion,
	stageAtOf,
	standingWordOf,
} from "@graph-bench/contracts";
import { Compare } from "../compare";
import type { ComparisonRecord, ExperimentRecord, Records } from "../records";
import { stateOf } from "./experiment-state";
import { Halts } from "./halts";
import { heldReplays } from "./held-replays";
import { isSelfCheck } from "./judged-pairs";
import { isJudgesStop } from "./judging-wait";
import { Work } from "./line-queue";
import { roundOf } from "./round";
import { mainResultOf, roundViewIn } from "./round-view";
import { setupsOf } from "./setups";
import { endedStage, lineJudgingStage, stageOf } from "./stage";
import { stageStandingOf, standingAt } from "./version-standing";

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
						cases: each.cases,
						...(each.unit ? { unit: each.unit } : {}),
						moved: each.moved,
						needed: each.needed,
						...(each.winRate ? { winRate: each.winRate } : {}),
						...(each.difference ? { difference: each.difference } : {}),
						...(each.guardrail ? { guardrail: each.guardrail } : {}),
						...(each.spread ? { spread: each.spread } : {}),
						...(each.withinSpread ? { withinSpread: each.withinSpread } : {}),
						...(each.identicalCases
							? { identicalCases: each.identicalCases }
							: {}),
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

/** D3-4: at judging, some of its judgments still to come. */
const isJudgingLeft = ({ kind, done = 0, of = 0 }: ExperimentStage) =>
	kind === "judging" && done < of;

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

/** What stopped its line last, while it runs and nothing is under way: `try` or `finish` refused, stopped or failed. */
function haltOn(
	records: Records,
	{ n, phase, opened }: ExperimentState,
	isUnderway: boolean,
): ExperimentStage["halt"] {
	const halt = Halts.last(records);
	if (!halt || halt.verb === "start" || phase !== "running" || isUnderway)
		return undefined;
	if (halt.at < opened) return undefined;
	if (isJudgesStop(halt.cause) && !Compare.filesToJudge(records, n).length)
		return undefined;
	return {
		cause: halt.cause,
		...(halt.next ? { next: halt.next } : {}),
		who: halt.who ?? "agent",
		at: halt.at,
	};
}

/** The held-back confirmations `finish` may still make (sequential-testing §3.6): the looks its conversations held back allow, less those any experiment took; none held back, none counted. */
function confirmationsLeftIn(
	records: Records,
	{ setup }: ExperimentRecord,
	heldBack: number,
): number | undefined {
	return heldBack
		? Compare.confirmationsLeftOf(
				heldBack,
				Compare.looksTakenBy(records, setup.cases.test ?? []).length,
			)
		: undefined;
}

function experimentShown(
	records: Records,
	record: ExperimentRecord,
): OverviewExperiment {
	const state = stateOf(records, record);
	const drawn = records.comparisons
		.of(state.n)
		.filter(({ setup }) => !isSelfCheck(setup));
	const comparisons = drawn
		.map((each) => comparisonShown(records, each))
		.sort((one, other) => other.n - one.n);
	const isUnderway = state.phase === "running" && Work.isUnderway(records);
	const replayed = new Set(
		heldReplays(records, record).map(({ version }) => version),
	);
	// m2: the original against itself, asked again in the same line, is judgments of that line: counted with the version at
	// work, as the dry run and start count them
	const selfChecks = records.comparisons
		.of(state.n)
		.filter(({ setup }) => isSelfCheck(setup));
	const halt = haltOn(records, state, isUnderway);
	const originalName = state.versions.find((each) => each.original)?.name;
	const originalReplays =
		originalName === undefined
			? undefined
			: standingAt(
					// one wave today: the original's replays on the whole set worked on
					(
						roundOf(records, record, originalName).waves[0] as {
							replays: Parameters<typeof standingAt>[0];
						}
					).replays,
					"original-replays",
					"replaying",
				);
	const namedNow = Work.doing(records)?.versions ?? [];
	// W-5: a line that names no version yet (its version being made, its server starting) stands as the records do, never
	// as if nothing were there: the stage never goes back to the start
	const isNaming =
		isUnderway && state.versions.some(({ name }) => namedNow.includes(name));
	// W-16: in progress, the versions its line names; naming none yet, as each stands (W-5)
	const isAtWork = (version: string) =>
		isUnderway && (!isNaming || namedNow.includes(version));
	const standings = state.versions.map(({ name, original }) => {
		const isNamed = isNaming ? namedNow.includes(name) : undefined;
		return stageStandingOf(
			records,
			record,
			{ name, original },
			[
				...drawn.filter(({ setup }) => setup.b === name),
				...(isNamed && !original ? selfChecks : []),
			],
			isNamed,
		);
	});
	// D1-2: a halt stands on the version its line stopped at, the newest the records stand on, even with none of its
	// count in yet (a try stopped on its judge files)
	const haltedName =
		halt &&
		state.versions.findLast(
			({ setAside }, at) => !setAside && standings[at] !== undefined,
		)?.name;
	const shown = state.versions.map(
		({ name, original, commit, setAside }, at): OverviewVersion => {
			const result = resultOf(drawn, state, name);
			const isUnjudged = comparisons
				.filter(({ b }) => b === name)
				.every(({ verdicts }) =>
					verdicts.every(({ standing }) => standing === "not judged yet"),
				);
			const why = records.versions.get(name)?.why;
			const decided = decidedOn(state, name);
			const standing = standings[at];
			// W-16: one not in the line under way stands as when none runs; in progress only while its judges still answer
			const isWorkedOn =
				isAtWork(name) ||
				(isUnderway &&
					standing?.kind === "judging" &&
					standing.done < standing.of);
			const progress = isWorkedOn &&
				standing && {
					doing: standing.doing,
					done: standing.done,
					of: standing.of,
				};
			const round = original
				? undefined
				: roundViewIn(records, record, name, isWorkedOn);
			// D3-4: one past its replays, its judges not yet answering, still stands at judging
			const stage =
				standing &&
				(standing.done ||
					standing.track.length ||
					original ||
					progress ||
					name === haltedName) &&
				!setAside
					? stageOf(records, standing, name, isWorkedOn, originalReplays, round)
					: undefined;
			const main = result && mainResultOf(records, result, round);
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
				...(stage ? { stage } : {}),
				...(setAside ? { setAside } : {}),
				...(round ? { round } : {}),
				...(main ? { main } : {}),
			};
		},
	);
	const atWork = shown.findLast((each) => each.progress);
	const judgingNow = isUnderway
		? lineJudgingStage(records, drawn, selfChecks, shown)
		: undefined;
	// V2-29: judge files waiting, said on the stage the page shows and the brief prints, one source
	const judgeFiles =
		state.phase === "running"
			? Compare.filesToJudge(records, state.n).length
			: 0;
	const waiting = judgeFiles
		? {
				waiting: `${judgeFiles} judge file${judgeFiles === 1 ? "" : "s"} waiting: gbench judge`,
			}
		: {};
	// D2-2: the version its line stopped at says the files waiting too: its next line follows from them; D3-4: so does
	// one whose judges are still to answer with no line at work on it (a line's own judging says its count, never a wait)
	const versions = shown.map((each) => {
		if (!each.stage) return each;
		if (halt && each.name === haltedName)
			return { ...each, stage: { ...each.stage, halt, ...waiting } };
		return !each.progress && isJudgingLeft(each.stage)
			? { ...each, stage: { ...each.stage, ...waiting } }
			: each;
	});
	// what is under way changes the best once it is done, never on the way
	const best = bestOf(
		versions,
		comparisons,
		state.rubric.criteria,
		atWork ? Work.before(records) : Number.POSITIVE_INFINITY,
	);
	// the list's chart: the best version's main question, else the version under way's
	const lineMain = (
		versions.find((each) => each.name === best?.version) ?? atWork
	)?.main;
	const ended = endedAs(records, state);
	const heldBack = state.cases.test?.threads ?? 0;
	const confirmationsLeft = confirmationsLeftIn(records, record, heldBack);
	const draw = records.calibrations.of(state.n).at(-1);
	const toLabel = (draw?.pairs ?? []).filter((pair) =>
		draw?.criteria.some((each) => pair.labels[each] === undefined),
	).length;
	return {
		n: state.n,
		question: state.question,
		phase: state.phase,
		at: [state.opened, state.ended ?? "", ...drawn.map(({ at }) => at)].reduce(
			// biome-ignore lint/complexity/useMathMinMax: ISO timestamps compared as strings; Math.max would give NaN
			(last, at) => (at > last ? at : last),
		),
		...(ended ? { ended } : {}),
		...(best ? { best } : {}),
		...(lineMain ? { main: lineMain } : {}),
		...(confirmationsLeft === undefined ? {} : { confirmationsLeft }),
		...(atWork?.progress
			? { doing: { ...atWork.progress, on: atWork.why ?? atWork.name } }
			: {}),
		stage: {
			...(endedStage(state, ended) ??
				judgingNow ??
				versions.findLast((each) => each.progress)?.stage ??
				versions.findLast((each) => each.stage)?.stage ?? {
					kind: "original-replays",
					at: stageAtOf("original-replays"),
					words: "original replays · not started",
				}),
			...waiting,
		},
		step: state.workOn,
		...(state.final ? { final: state.final } : {}),
		cases: state.cases.tuning.count + (state.cases.test?.count ?? 0),
		heldBack,
		heldBackCases: state.cases.test?.count ?? 0,
		workedOn: state.cases.tuning.threads,
		spent: state.spent,
		questions: state.rubric.criteria,
		versions,
		comparisons,
		...(toLabel ? { toLabel } : {}),
	};
}

/** Changes when what the overview says may have: the records, what a line is doing, or a minute more of it (in flight, stalled). */
const changeMarkOf = (records: Records): string =>
	`${records.project.recordsFolder}\n${records.changeMark()}\n${Work.isUnderway(records)} ${Work.doingWords(records)}${Work.isUnderway(records) ? ` ${Math.floor(Date.now() / 60_000)}` : ""}`;

/**
 * What one experiment shown is told from: the change mark, and while a line is under way what only this process holds of it
 * (its replays in flight, its next try) and the clock its pace and stall are read on, so a kept one never says a word
 * worked out afresh would not.
 */
const shownMarkOf = (records: Records): string =>
	Work.isUnderway(records)
		? `${changeMarkOf(records)}\n${JSON.stringify(Work.inFlight(records))} ${Work.nextTry(records)} ${Date.now()}`
		: changeMarkOf(records);

/** The experiments shown since `mark`, by number. */
let keptShown: { mark: string; byNumber: Map<number, OverviewExperiment> } = {
	mark: "",
	byNumber: new Map(),
};

function experimentOf(
	records: Records,
	n: number,
): OverviewExperiment | undefined {
	const mark = shownMarkOf(records);
	if (keptShown.mark !== mark) keptShown = { mark, byNumber: new Map() };
	const kept = keptShown.byNumber.get(n);
	if (kept) return kept;
	const record = records.experiments.get(n);
	if (!record) return undefined;
	const shown = experimentShown(records, record);
	keptShown.byNumber.set(n, shown);
	return shown;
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
	/** How many lines `of` lists, experiments and setups alike, counted without reading them: the rail's count (D1-11). */
	lineCount: (records: Records): number =>
		records.experiments.count() + records.setups.count(),
	/**
	 * D1-2: the experiment's state word, one for show's head, the brief and the page's stage: `stopped` while its line
	 * stands halted (nothing runs), else its phase.
	 */
	stateWordOf: (
		phase: ExperimentLine["phase"],
		stage: ExperimentStage | undefined,
	): string => (phase === "running" && stage?.halt ? "stopped" : phase),
	/** Where an experiment stands, in the words the page shows: its stage under way, what stopped it, or how it ended. */
	stageIn: (records: Records, experiment: ExperimentRecord): ExperimentStage =>
		experimentOf(records, experiment.n)?.stage as ExperimentStage,
	/** How `finish` ended it, in its stage's words (`finished · v2 confirmed`); none while it runs or once another start stopped it. */
	finishedWordsOf: (
		records: Records,
		experiment: ExperimentRecord,
	): string | undefined => {
		const state = stateOf(records, experiment);
		const ended = endedAs(records, state);
		return ended === "finished" ? endedStage(state, ended)?.words : undefined;
	},
	/** Where the running experiment stands, in the words the page shows; none when none runs. */
	stageNow: (records: Records): ExperimentStage | undefined => {
		const running = records.experiments
			.list()
			.findLast((each) => stateOf(records, each).phase === "running");
		return running && experimentOf(records, running.n)?.stage;
	},
	/** Changes when what it says may have: the records, what a line is doing, or a minute more of it (in flight, stalled). */
	markOf: changeMarkOf,
	/** Experiment `n` as `of` lists it, worked out alone and kept while nothing it is told from changed: a verb reading one pays for one. */
	experimentOf,
	/** An experiment in its line alone. */
	lineOf: ({
		n,
		question,
		phase,
		at,
		ended,
		best,
		main,
		doing,
		stage,
		confirmationsLeft,
	}: OverviewExperiment): ExperimentLine => ({
		n,
		question,
		phase,
		at,
		...(ended ? { ended } : {}),
		...(best ? { best } : {}),
		...(main ? { main } : {}),
		...(doing ? { doing } : {}),
		...(stage ? { stage } : {}),
		...(confirmationsLeft === undefined ? {} : { confirmationsLeft }),
	}),
};
