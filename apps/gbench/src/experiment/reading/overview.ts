// The experiments as the page and the index list them: each with its versions, their results against the original, how far
// the one under way is, and its best version so far. Worked out from the records alone: no reader, judge or git runs here.
import { dirname } from "node:path";
import {
	type CaseStand,
	type CasesCovered,
	type Decision,
	type ExperimentLine,
	type ExperimentListed,
	type ExperimentSetup,
	type ExperimentStage,
	type ExperimentState,
	hasResult,
	keptBefore,
	type NowDoing,
	type OverviewComparison,
	type OverviewExperiment,
	type OverviewVersion,
	replayCountText,
	standingWordOf,
	type VersionStop,
} from "@graph-bench/contracts";
import { CompareReading, judgedTakenOut } from "../../compare/reading";
import { sameFolderIn } from "../../lib/repository";
import type { Pause } from "../../lib/work-slices";
import {
	type ComparisonRecord,
	type ExperimentRecord,
	forExperiment,
	inEveryPlace,
	isListedIn,
	type RecordsReader,
	versionNumbersOf,
	versionsUntried,
	withStopped,
} from "../../records/reader";
import { casesShown, openingsOf } from "./cases-listed";
import {
	caseStandsIn,
	caseStandsOf,
	partialMarkOf,
	perCaseOf,
	replaysInOf,
} from "./cases-tried";
import { originalIn, referenceOf, stateOf } from "./experiment-state";
import {
	EACH_TIME,
	experimentsKept,
	hasMoved,
	type KeptReading,
	keptOf,
} from "./experiments-kept";
import { HaltsReading, isJudgesStop } from "./halts";
import { heldReplays } from "./held-replays";
import { ASKED_LATELY_MS, nowDoing } from "./now-doing";
import { isForJudges, itselfOf } from "./original-alone";
import { setupsHeld, setupsOf } from "./setups";
import { inFlightWords } from "./stage-pace";
import {
	judgingTimedOf,
	soFarWords,
	stageNameOf,
	stageTimesOf,
	startTimesOf,
} from "./stage-times";
import {
	comparisonOf,
	comparisonsShown,
	comparisonTimesOf,
	confirmingOf,
	isJudged,
	judgedAnewIn,
	newestComparisonOf,
} from "./standing-comparison";
import { runsFilling, threadsUnnamed } from "./threads-free";
import {
	byWaveOf,
	isLeft,
	judgingIn,
	replaysStandingOf,
	type Standing,
	standingOf,
} from "./version-standing";
import { addedByWave, confirmingOn, wantedOf, wavesOf } from "./waves";
import { WorkNow } from "./work-now";
import { yourTurnOf } from "./your-turn";

/** An experiment as its own tables say it. */
export type ExperimentShown = Omit<
	OverviewExperiment,
	"cases" | "recorded" | "everyCase"
>;

const isSelfCheck = ({ setup }: ComparisonRecord) => setup.a === setup.b;

/** What a comparison came to on each question, as the page and the index show it. */
function verdictsShown(
	records: RecordsReader,
	{ n }: ComparisonRecord,
): OverviewComparison["verdicts"] {
	const verdicts = CompareReading.stateOf(records, n)?.verdicts ?? [];
	return verdicts.map(({ reading, grader, ...each }) =>
		!hasResult(each)
			? {
					reading,
					grader,
					standing: "not judged yet",
					...(each.spread ? { spread: each.spread } : {}),
				}
			: {
					reading,
					grader,
					standing: each.standing,
					n: each.n,
					cases: each.cases,
					moved: each.moved,
					...(each.went ? { went: each.went } : {}),
					...(each.noVerdict ? { noVerdict: each.noVerdict } : {}),
					...(each.winRate ? { winRate: each.winRate } : {}),
					...(each.difference ? { difference: each.difference } : {}),
					...(grader === "single" && each.sides ? { sides: each.sides } : {}),
					...(each.guardrail ? { guardrail: each.guardrail } : {}),
					...(each.spread ? { spread: each.spread } : {}),
					...(each.identicalCases
						? { identicalCases: each.identicalCases }
						: {}),
				},
	);
}

function comparisonShown(
	records: RecordsReader,
	experiment: ExperimentRecord,
	{ comparison, tookOn }: ReturnType<typeof comparisonsShown>[number],
): OverviewComparison {
	const { n, at, setup } = comparison;
	return {
		n,
		at,
		a: setup.a,
		b: setup.b,
		...(setup.isConfirming ? { isConfirming: true as const } : {}),
		verdicts: verdictsShown(records, comparison),
		...comparisonTimesOf(records, experiment, comparison),
		...(tookOn.length ? { tookOn } : {}),
	};
}

/** A comparison shown, kept by itself: an experiment of many is worked out one of them at a time. */
const comparisonShownOnce = (
	records: RecordsReader,
	experiment: ExperimentRecord,
	shown: ReturnType<typeof comparisonsShown>[number],
	kept: KeptReading,
): OverviewComparison =>
	kept(
		`comparison ${shown.comparison.n} shown`,
		() => comparisonShown(records, experiment, shown),
		[shown.tookOn.join()],
	);

const unitOf = ({ doing }: Pick<Standing, "doing">) =>
	doing === "judging" ? "replays judged" : "replays";

/** What a stage left short with no line at work on it ends on: the page's word for it, and show's head (D5-1). */
const STOPPED_SHORT = ", stopped";

/** A standing in the words the page and the CLI both say: `replaying v21 · 7 of 18 replays`, `judging v21 · 18 of 24 replays judged`. */
function stageWordsOf(
	{ at, done, of, doing }: Standing,
	version: string,
	isUnderway: boolean,
	paceWords = "",
	cameTo?: Decision["kind"],
	/** Of replays in, those there before the last wave. */
	kept = 0,
): string {
	// all in is done, the line under way or not (V2-28): it waits on what comes next, never replays what is in. A version's
	// own replays, and those that confirm it, keep their count until its judges are asked, a moment later: a word between
	// the two would only flash
	const isAboutToJudge =
		isUnderway && (at === 2 || (at === 4 && doing !== "judging"));
	if (done === of && (of > 0 || !isUnderway) && !isAboutToJudge)
		return at === 3
			? `${version} judged`
			: at === 4
				? `confirmation ${cameTo ? `· ${cameTo}` : "done"}`
				: `${version} replayed`;
	const counted =
		at === 3 || doing === "judging"
			? `${done} of ${of} ${unitOf({ doing })}`
			: replayCountText(done, of, kept);
	const count = `${counted}${done === of ? "" : paceWords}`;
	const words =
		at === 3
			? `judging ${version} · ${count}`
			: at === 4
				? `confirmation · ${count}`
				: `replaying ${at === 1 ? "the original" : version} · ${count}`;
	return `${words}${doing === "waiting on the rate limit" ? " · waiting on the rate limit" : ""}${isUnderway ? "" : STOPPED_SHORT}`;
}

/** When the count under way last moved, from its records alone: its newest item in, else when the stage started. */
function lastMoveOf({ timed }: Standing): string | undefined {
	const at = timed.doneAt.at(-1) ?? timed.startedAt;
	return at === undefined ? undefined : new Date(at).toISOString();
}

/**
 * How the count under way goes, after it: its time left, told from the records' times (T150); for replays, those in
 * flight too, as of the read (D4-2).
 */
function paceWordsOf(
	records: RecordsReader,
	standing: Standing,
	leftWords: string,
): string {
	if (standing.doing === "judging") return leftWords;
	// its server still starting is no replay late
	if (WorkNow.isBeforeReplays(records)) return "";
	const { doneAt, startedAt = 0 } = standing.timed;
	// F24: a line takes its time to start its servers: no replay is out before it is sent
	const quietMs =
		Date.now() -
		Math.max(doneAt.at(-1) ?? startedAt, WorkNow.inFlightSince(records) ?? 0);
	return leftWords + inFlightWords(WorkNow.inFlight(records), quietMs);
}

function stageOf(
	records: RecordsReader,
	standing: Standing,
	version: string,
	isUnderway: boolean,
	{
		against,
		besideReplays,
		linesBegan = [],
		byWave = {},
		firstAskedAt,
		judgedIn,
		cameTo,
	}: {
		/** The version it is judged against, where that isn't the original. */
		against?: string | undefined;
		/** Those of what it is judged against, on its cases. */
		besideReplays?: Standing | undefined;
		linesBegan?: readonly number[];
		byWave?: ReturnType<typeof byWaveOf>;
		firstAskedAt?: string | undefined;
		judgedIn?: ComparisonRecord | undefined;
		cameTo?: Decision["kind"] | undefined;
	} = {},
): ExperimentStage {
	const nextTry = WorkNow.nextTry(records);
	const since = isUnderway ? lastMoveOf(standing) : undefined;
	// T149: each stage of the track begun so far, timed by its records; T150: the one under way its time left
	const timed = [
		...(besideReplays && standing.at !== 1 ? [besideReplays] : []),
		...standing.track,
		standing,
	].map((each) =>
		stageTimesOf(
			{
				...each,
				name: stageNameOf(each.at, version, against),
				lineBegan: WorkNow.began(records),
				linesBegan,
				...(each === besideReplays ? { besideFrom: firstAskedAt } : {}),
			},
			isUnderway && each === standing,
		),
	);
	const times = timed.map(({ times: its }) => ({
		...its,
		...(byWave[its.at] ? { waves: byWave[its.at] } : {}),
	}));
	const own = [...standing.track, standing].find(({ at }) => at <= 2);
	const start = startTimesOf(
		own?.timed,
		besideReplays?.timed,
		linesBegan,
		// with replays reused from before there is no first one to wait for
		isUnderway && !own?.done ? WorkNow.began(records) : undefined,
	);
	const judged =
		standing.at < 3 && judgedIn ? judgingIn(records, [judgedIn]) : undefined;
	return {
		at: standing.at,
		done: standing.done,
		of: standing.of,
		unit: unitOf(standing),
		words:
			start && !start.endedAt
				? `starting ${version}`
				: stageWordsOf(
						standing,
						version,
						isUnderway,
						isUnderway
							? paceWordsOf(records, standing, timed.at(-1)?.paceWords ?? "")
							: undefined,
						cameTo,
						keptBefore(byWave[standing.at]),
					),
		...(standing.at === 4 && !isUnderway && cameTo ? { cameTo } : {}),
		...(since ? { since } : {}),
		...(isUnderway && standing.judgments?.of && isLeft(standing)
			? { judgments: standing.judgments }
			: {}),
		times,
		...(judged?.done
			? {
					judged: {
						done: judged.done,
						of: judged.of,
						...(byWave[3] ? { waves: byWave[3] } : {}),
					},
				}
			: {}),
		...(start ? { start } : {}),
		...(isUnderway && nextTry && standing.doing === "waiting on the rate limit"
			? { nextTry: new Date(nextTry).toISOString() }
			: {}),
	};
}

/** V1-43: its server didn't start, with none of its replays in: it stands at its start. */
const notStarted = (
	stage: ExperimentStage,
	version: string,
	{ startedAt, at }: VersionStop,
): ExperimentStage => ({
	...stage,
	at: 0,
	words: `starting ${version}${STOPPED_SHORT}`,
	...(startedAt ? { start: { startedAt, endedAt: at } } : {}),
});

/** How many pairs wait for the person's own label, on what is asked of the cases listed now. */
export function pairsToLabel(
	records: Pick<RecordsReader, "calibrations">,
	{ n, setup }: ExperimentRecord,
): number {
	const draw = records.calibrations.of(n).at(-1);
	const isListed = isListedIn(setup.file.read);
	return (draw?.pairs ?? []).filter(
		(pair) =>
			isListed(pair.case) &&
			draw?.criteria.some((each) => pair.labels[each] === undefined),
	).length;
}

/**
 * V2-29: `4 judge files waiting: gbench judge --panel`; D4-9: files of several versions, how many each, so the count a stopped
 * line says of its own version is found in it: `95 judge files waiting (92 of v2, 3 of v1): gbench judge --panel`.
 */
export function judgeFilesWaitingWords(
	byVersion: readonly { version: string; files: number }[],
): string {
	const files = byVersion.reduce((sum, each) => sum + each.files, 0);
	const split =
		byVersion.length > 1
			? ` (${byVersion.map(({ version, files }) => `${files} of ${version}`).join(", ")})`
			: "";
	return `${files} judge file${files === 1 ? "" : "s"} waiting${split}: gbench judge --panel`;
}

/** D3-4: some of its replays still to judge. */
const isJudgingLeft = ({ unit, done = 0, of = 0 }: ExperimentStage) =>
	unit === "replays judged" && done < of;

/** The comparison a version's last final check is read on, from the moment its judges are asked, whatever it comes to: confirmed,
 * not, or can't tell; none on an earlier rubric than its result's. */
const confirmationIn = (
	drawn: readonly ComparisonRecord[],
	version: string,
	result: ComparisonRecord | undefined,
): number | undefined =>
	drawn.findLast(
		({ setup }) =>
			setup.b === version &&
			setup.isConfirming &&
			setup.rubric >= (result?.setup.rubric ?? 0),
	)?.n;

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
	records: RecordsReader,
	{ n, ended }: Pick<ExperimentState, "n" | "ended">,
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
 * two alike. One judged by earlier questions alone is not among them (runs-cases-waves#D9).
 * Each by its last comparison with an answer on every question, of those given.
 */
function bestOf(
	versions: readonly OverviewVersion[],
	comparisons: readonly OverviewComparison[],
	questions: ExperimentState["rubric"]["criteria"],
): ExperimentLine["best"] {
	const original = versions.find((each) => each.original)?.name;
	const onQuestionsNow = versions.filter((each) => !each.earlierQuestions);
	const read = onQuestionsNow.flatMap(({ name, result, decided }) => {
		const whole = comparisons.filter(
			({ a, b, isConfirming, verdicts }) =>
				a === original &&
				b === name &&
				!isConfirming &&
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
											...(asked.reader ? { reader: asked.reader } : {}),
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
						decided: decided?.kind,
						score:
							better -
							results.filter((each) => each.standing === "worse").length,
					},
				]
			: [];
	});
	const best =
		read.findLast((each) => each.decided === "confirmed") ??
		read.reduce<(typeof read)[number] | undefined>(
			(most, each) => (most && most.score > each.score ? most : each),
			undefined,
		);
	return (
		best && {
			version: best.version,
			...(best.decided ? { decided: best.decided } : {}),
			results: best.results,
		}
	);
}

/** What stopped its line last, while it runs and nothing is under way: `try` or `finish` refused, stopped or failed. */
function haltOn(
	records: RecordsReader,
	{ n, phase, opened }: ExperimentState,
	isUnderway: boolean,
): ExperimentStage["halt"] {
	const halt = HaltsReading.last(records);
	if (!halt || halt.verb === "start" || phase !== "running" || isUnderway)
		return undefined;
	if (halt.at < opened) return undefined;
	if (
		isJudgesStop(halt.cause) &&
		!CompareReading.filesToJudge(records, n, WorkNow.judgedFor(records)).length
	)
		return undefined;
	const { cause, at } = halt;
	// the budget it wanted was given since: its line is the agent's to type again
	if (
		HaltsReading.isBudgets(halt) &&
		!HaltsReading.waitsForBudget(records, halt)
	)
		return { cause, who: "agent", at };
	return {
		cause,
		...(halt.next ? { next: halt.next } : {}),
		who: halt.who ?? "agent",
		at,
	};
}

/** How it ended, in words: `finish` with what it found of the version it confirmed on, or another experiment started. */
function endedStage(
	{ decisions }: ExperimentState,
	ended: ExperimentLine["ended"],
): ExperimentStage | undefined {
	if (!ended) return undefined;
	const last = decisions.at(-1);
	return {
		at: 5,
		words:
			ended === "stopped"
				? "stopped: another experiment took its place"
				: `finished${last ? ` · ${last.version} ${last.kind}` : ""}`,
	};
}

/**
 * V5-m15: one line judging several versions at once (start re-asking on a changed question): the stage counts every
 * judgment it asked, the original against itself once, under the names of all it judges; none for one version alone.
 */
function lineJudgingStage(
	records: RecordsReader,
	judgedIn: ReadonlyMap<string, ComparisonRecord>,
	originalName: string | undefined,
	judged: readonly OverviewVersion[],
): ExperimentStage | undefined {
	const names = judged
		.filter(
			({ original, progress }) => !original && progress?.doing === "judging",
		)
		.map(({ name }) => name);
	if (names.length < 2) return undefined;
	const judging = judgingIn(
		records,
		[...names, originalName ?? ""].flatMap((each) => judgedIn.get(each) ?? []),
	);
	return isLeft(judging)
		? stageOf(records, judging, names.join(", "), true)
		: undefined;
}

/** An experiment's comparisons but the original's with itself. */
const besideItselfOf = (
	records: RecordsReader,
	{ n }: Pick<ExperimentRecord, "n">,
): ComparisonRecord[] =>
	records.comparisons.of(n).filter((each) => !isSelfCheck(each));

function experimentShown(
	records: RecordsReader,
	record: ExperimentRecord,
	kept: KeptReading = EACH_TIME,
): ExperimentShown {
	const state = stateOf(records, record);
	const drawn = besideItselfOf(records, record);
	const shownOf = (its: readonly ComparisonRecord[]) =>
		comparisonsShown(records, its)
			.map((each) => comparisonShownOnce(records, record, each, kept))
			.sort((one, other) => other.n - one.n);
	const comparisons = shownOf(drawn);
	const isUnderway = state.phase === "running" && WorkNow.isUnderway(records);
	const replayed = new Set(
		heldReplays(records, record).map(({ version }) => version),
	);
	const halt = haltOn(records, state, isUnderway);
	// a version left behind has files too: only the last line's are with the judges
	const judgedFor = WorkNow.judgedFor(records);
	const isAsked = (n: number) => judgedFor?.includes(n) ?? true;
	const replayLinesBegan = (record.setup.replayLinesBegan ?? []).map((at) =>
		Date.parse(at),
	);
	const originalName = state.versions.find((each) => each.original)?.name;
	const isAgainstOriginal = (version: string) =>
		version !== originalName &&
		referenceOf(records, record, version) === originalName;
	// what a version is judged against, on its cases: another version only has those it was asked itself, never sent for it
	const besideReplaysOf = (version: string) => {
		if (originalName === undefined || version === originalName)
			return undefined;
		const its = wantedOf(record.setup, version);
		const beside = referenceOf(records, record, version);
		const wanted =
			beside === originalName
				? its
				: new Map(
						[...wantedOf(record.setup, beside)].flatMap(([name, replays]) => {
							const compared = Math.min(replays, its.get(name) ?? 0);
							return compared ? [[name, compared] as const] : [];
						}),
					);
		return replaysStandingOf(records, record, beside, wanted, 1);
	};
	const namedNow = isUnderway ? WorkNow.namedNow(records) : [];
	// W-5: a line that names no version yet (its version being made, its server starting) stands as the records do, never
	// as if nothing were there: the stage never goes back to the start
	const isNaming =
		isUnderway && state.versions.some(({ name }) => namedNow.includes(name));
	// W-16: in progress, the versions its line names; D4-6: naming none yet (another line taking over, its version being
	// made), none is: each reads as its records stand, a stopped one stopped (W-5: never back to the start)
	// what a version was asked last on the cases worked on; the original's against itself is its own, counted in no version's
	const judgedIn = new Map(
		state.versions.flatMap(({ name }) => {
			const newest = newestComparisonOf(
				records,
				record,
				referenceOf(records, record, name),
				name,
			);
			return newest ? [[name, newest] as const] : [];
		}),
	);
	const lineBegan = WorkNow.began(records)?.recordedAt;
	// the original beside a version is at work from that version's start until its own replays are in, then, where it is to
	// be judged on some of this line, until it is; from there on it holds still
	const isOriginalAtWork = (original: string) => {
		const wanted = wantedOf(record.setup, original);
		const its = replaysStandingOf(records, record, original, wanted, 1);
		const lastIn = its.timed.doneAt.at(-1) ?? 0;
		return (
			namedNow.join() === original ||
			(namedNow.includes(original) && isLeft(its)) ||
			namedNow.some((version) => {
				const beside = isAgainstOriginal(version)
					? besideReplaysOf(version)
					: undefined;
				return beside && isLeft(beside);
			}) ||
			(lineBegan !== undefined &&
				lastIn >= lineBegan &&
				isForJudges(records, record, original) &&
				(judgedIn.get(original)?.n ?? 0) <= WorkNow.before(records))
		);
	};
	const isAtWork = (version: string) =>
		isNaming &&
		(version === originalName
			? isOriginalAtWork(version)
			: namedNow.includes(version));
	const standings = state.versions.map(({ name, original }) =>
		standingOf(
			records,
			record,
			{ name, original },
			{
				judgedIn: judgedIn.get(name),
				confirmedIn: drawn.findLast(
					({ setup }) => setup.b === name && setup.isConfirming,
				),
			},
			isNaming ? namedNow.includes(name) || isAtWork(name) : undefined,
		),
	);
	// D1-2: a halt stands on the version its line stopped at, the newest the records stand on, even with none of its
	// count in yet (a try stopped on its judge files)
	const haltedName =
		halt &&
		(
			state.versions.find(
				({ name }) => /^(\S+?)(?:'s)?(?: |$)/.exec(halt.cause)?.[1] === name,
			) ??
			state.versions.findLast((_, at) => {
				const standing = standings[at];
				// the original alone, with all it was asked in, did not stop: the first version did, before it joined
				return (
					standing && (state.versions.length > 1 || standing.done < standing.of)
				);
			})
		)?.name;
	const shown = state.versions.map(
		({ name, original, commit }, at): OverviewVersion => {
			const result = original
				? undefined
				: comparisonOf(
						records,
						record,
						referenceOf(records, record, name),
						name,
					);
			const stopped = HaltsReading.stopOf(records, state.n, name);
			const against = referenceOf(records, record, name);
			const waves = addedByWave(record.setup, name);
			// judged again on a changed rubric, all its cases are the line's, whichever its last wave added
			const anew = judgedAnewIn(records, record, against, name);
			const round = anew
				? [...new Set(anew.setup.pairs.map((pair) => pair.case))]
				: waves.at(-1)?.map((each) => each.case);
			const itself = original ? itselfOf(records, record) : undefined;
			const isUnjudged = comparisons
				.filter(({ b }) => b === name)
				.every(({ verdicts }) =>
					verdicts.every(({ standing }) => standing === "not judged yet"),
				);
			const why = records.versions.get(name)?.why;
			const takenOut = original ? [] : judgedTakenOut(records, state.n, name);
			const decided = decidedOn(state, name);
			const standing = standings[at];
			const isJudging = standing?.doing === "judging";
			// W-16: one not in the line under way stands as when none runs; in progress only while its judges still answer.
			// Judged, it is done, though its line still waits for the original against itself
			const isWorkedOn =
				(isAtWork(name) && !(isJudging && !isLeft(standing))) ||
				(isUnderway &&
					isJudging &&
					isLeft(standing) &&
					isAsked(judgedIn.get(name)?.n ?? 0));
			const progress = isWorkedOn &&
				standing && {
					doing: standing.doing,
					done: standing.done,
					of: standing.of,
					...(lineBegan === undefined
						? {}
						: { startedAt: new Date(lineBegan).toISOString() }),
				};
			const confirmation = confirmationIn(drawn, name, result);
			const isNotStarted =
				stopped?.kind === "not started" && !standing?.done && !isWorkedOn;
			// D3-4: one past its replays, its judges not yet answering, still stands at judging
			const stage =
				standing &&
				(standing.done ||
					standing.track.length ||
					original ||
					progress ||
					stopped ||
					name === haltedName)
					? stageOf(records, standing, name, isWorkedOn, {
							against: against === originalName ? undefined : against,
							besideReplays: besideReplaysOf(name),
							linesBegan: replayLinesBegan,
							byWave: byWaveOf(
								records,
								record,
								name,
								isAgainstOriginal(name) ? originalName : undefined,
								judgedIn.get(name),
							),
							firstAskedAt: wavesOf(record.setup, name)[0]?.at,
							judgedIn: judgedIn.get(name),
							cameTo: decided?.kind,
						})
					: undefined;
			return {
				name,
				original,
				commit,
				...(why ? { why } : {}),
				...(result ? { result: result.n } : {}),
				...(anew && !original ? { judgedAnew: anew.n } : {}),
				...(takenOut.length ? { judgedTakenOut: takenOut } : {}),
				...(confirmation === undefined ? {} : { confirmation }),
				...(against === originalName ? {} : { against }),
				...(result && result.setup.rubric < state.rubrics.length
					? { earlierQuestions: true as const }
					: {}),
				...(itself ? { itself: verdictsShown(records, itself) } : {}),
				...(isUnjudged &&
				!original &&
				(replayed.has(name) || progress || stopped)
					? { unjudged: true as const }
					: {}),
				...(decided ? { decided } : {}),
				...(progress ? { progress } : {}),
				...(stopped ? { stopped } : {}),
				...(stage
					? { stage: isNotStarted ? notStarted(stage, name, stopped) : stage }
					: {}),
				...(waves.length > 1 ? { waves } : {}),
				// those that confirm it are none of its list
				...(progress &&
				round &&
				// a version's line asks the original for replays on its own cases
				!(
					original &&
					state.versions.some((each) => !each.original && isAtWork(each.name))
				) &&
				!WorkNow.isConfirming(records)
					? { inRound: round }
					: {}),
			};
		},
	);
	const atWork = shown.findLast((each) => each.progress);
	const judgingNow = isUnderway
		? lineJudgingStage(records, judgedIn, originalName, shown)
		: undefined;
	// V2-29: judge files waiting, said on the stage the page shows and the brief prints, one source
	const judgeFiles =
		state.phase === "running"
			? CompareReading.filesToJudgeByVersion(records, state.n, judgedFor)
			: [];
	const waiting = judgeFiles.length
		? { waiting: judgeFilesWaitingWords(judgeFiles) }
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
		atWork
			? shownOf(drawn.filter(({ n }) => n <= WorkNow.before(records)))
			: comparisons,
		state.rubric.criteria,
	);
	const ended = endedAs(records, state);
	const toLabel = pairsToLabel(records, record);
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
		...(atWork?.progress
			? { doing: { ...atWork.progress, on: atWork.why ?? atWork.name } }
			: {}),
		stage: {
			...(endedStage(state, ended) ??
				judgingNow ??
				versions.findLast((each) => each.progress)?.stage ??
				versions.findLast((each) => each.stage)?.stage ?? {
					at: 1,
					words: "no version tried yet",
				}),
			// a line that stopped before its version had anything to show
			...(halt && !versions.some((each) => each.stage?.halt) ? { halt } : {}),
			...waiting,
		},
		step: state.workOn,
		...(state.final ? { final: state.final } : {}),
		spent: state.spent,
		questions: state.rubric.criteria,
		versions,
		comparisons,
		...(toLabel ? { toLabel } : {}),
	};
}

/** What each place's line is doing. */
const workMarkOf = (records: RecordsReader): string =>
	inEveryPlace(records).map(lineMarkOf).join("\n");

/** What a line is doing, and a minute more of it while in flight (how long they have been out is said by the minute). */
const lineMarkOf = (records: RecordsReader): string =>
	`${WorkNow.markOf(records)} ${WorkNow.doing(records)} ${WorkNow.judgedFor(records)} ${WorkNow.isJudgeInLoop(records, ASKED_LATELY_MS)}${WorkNow.isUnderway(records) ? ` ${Math.floor(Date.now() / 60_000)}` : ""}`;

/** An experiment as the list shows it, before what its cases and this moment add. */
const shownOnce = (
	records: RecordsReader,
	record: ExperimentRecord,
	kept: KeptReading,
): ExperimentShown =>
	kept("shown", () =>
		experimentShown(forExperiment(records, record), record, kept),
	);

/** Every experiment as the list shows it, newest first. */
function experimentsShown(records: RecordsReader): ExperimentShown[] {
	const all = records.experiments.list();
	const keptOf = experimentsKept(records, all);
	return all.map((each) => shownOnce(records, each, keptOf(each)));
}

/**
 * The name of the version to come, while the original stands alone: once it is judged, or replayed where no judge is to be
 * asked, there is something to measure a version from.
 */
function nextToComeOf(
	records: RecordsReader,
	record: ExperimentRecord,
): string | undefined {
	if (record.ended || record.setup.versions.length > 1) return undefined;
	const original = originalIn(records, record);
	// one judged since on more cases is over too, not the earlier one alone
	const newest = newestComparisonOf(records, record, original, original);
	const replays = replaysStandingOf(
		records,
		record,
		original,
		wantedOf(record.setup, original),
		1,
	);
	// stopped on a further wave, the earlier one's judging is not the end of it
	if (!replays.done || isLeft(replays)) return undefined;
	const isReady =
		!isForJudges(records, record, original) ||
		(newest !== undefined && isJudged(records, newest));
	return isReady ? versionNumbersOf(records, record).next : undefined;
}

/** Where a version stands on every case, its own and in each comparison of it, by the name the records keep it by. */
function casesCovered(
	records: RecordsReader,
	record: ExperimentRecord,
	kept: string,
	version: OverviewVersion,
	comparisons: readonly OverviewComparison[],
): {
	own: CasesCovered & Pick<OverviewVersion, "confirming">;
	its: ReadonlyMap<number, CasesCovered>;
} {
	const isAtConfirming = version.stage?.at === 4;
	const isConfirming = version.progress !== undefined && isAtConfirming;
	const coveredBy = (
		stands: CaseStand[] | undefined,
		inRound?: string[],
	): CasesCovered => ({
		...(stands ? { stands } : {}),
		...(stands?.includes("in this wave")
			? { replaysIn: replaysInOf(records, record, kept) }
			: {}),
		...(inRound ? { inRound } : {}),
	});
	const { progress, inRound, judgedAnew, result } = version;
	const atWork = {
		...(progress ? { progress } : {}),
		...(inRound ? { inRound } : {}),
		isConfirming,
	};
	const own = coveredBy(caseStandsOf(records, record, kept, atWork), inRound);
	const against = referenceOf(records, record, kept);
	const roundConfirming = isConfirming
		? [...confirmingOn(record.setup, kept).keys()]
		: undefined;
	// under way on a rubric changed since, the earlier one is not it
	const isDrawn = isConfirming
		? confirmingOf(records, record, kept) !== undefined
		: comparisons.some(
				({ b, isConfirming }) => b === version.name && isConfirming,
			);
	const confirming =
		isAtConfirming && !isDrawn && !version.original
			? coveredBy(
					caseStandsIn(
						records,
						record,
						{
							a: originalIn(records, record),
							b: kept,
							isConfirming: true,
						},
						atWork,
					),
					roundConfirming,
				)
			: undefined;
	return {
		own: { ...own, ...(confirming ? { confirming } : {}) },
		its: new Map(
			comparisons.flatMap(({ n }) => {
				const comparison = records.comparisons.get(n);
				if (comparison?.setup.b !== kept) return [];
				if (n === (judgedAnew ?? result)) return [[n, own] as const];
				const { setup } = comparison;
				return [
					[
						n,
						coveredBy(
							caseStandsIn(records, record, setup, atWork),
							setup.isConfirming
								? roundConfirming
								: setup.a === against
									? inRound
									: undefined,
						),
					] as const,
				];
			}),
		),
	};
}

/** What a version's cases say of it, in its own list and in each comparison, and what one took of it. */
const onItsCases = (
	records: RecordsReader,
	record: ExperimentRecord,
	name: string,
	version: OverviewVersion,
	comparisons: readonly OverviewComparison[],
	kept: KeptReading,
) =>
	kept(
		`${name} on its cases`,
		() => ({
			covered: casesCovered(records, record, name, version, comparisons),
			perCase: perCaseOf(records, record, name),
		}),
		[version],
	);

/** What an experiment's stopped versions are read by: it, with them among its versions. */
const keptOfStopped = (kept: KeptReading): KeptReading =>
	keptOf(kept, "with those stopped");

/** Those stopped, each as it was left, and what of its comparisons is told by their cases: beside the list, in no count. */
function stoppedShown(
	records: RecordsReader,
	record: ExperimentRecord,
	kept: KeptReading,
): Pick<OverviewExperiment, "comparisons"> & {
	stoppedEarly: OverviewVersion[];
} {
	const { stopped } = record.setup;
	if (!stopped) return { comparisons: [], stoppedEarly: [] };
	const whole = withStopped(record);
	const ofWhole = keptOfStopped(kept);
	const { versions, comparisons } = withItsCases(
		records,
		whole,
		shownOnce(records, whole, ofWhole),
		ofWhole,
	);
	const isStopped = (name: string) => name in stopped;
	return {
		comparisons: comparisons.filter(({ b }) => isStopped(b)),
		stoppedEarly: versions
			.filter((_, at) => isStopped(whole.setup.versions[at] ?? ""))
			.map(({ progress: _, ...each }) => ({
				...each,
				isStoppedEarly: true as const,
			})),
	};
}

/** An experiment with its cases and what goes on on it now, by its own rows and its line. */
function withItsCases(
	records: RecordsReader,
	record: ExperimentRecord,
	each: ExperimentShown,
	keep: KeptReading,
	/** Names what is added as `each` is named: its stopped versions are read by their kept names. */
	named: <T>(added: T) => T = (added) => added,
): OverviewExperiment {
	const nextToCome = nextToComeOf(records, record);
	const now = nowDoing(records, record, each);
	const byCase = each.versions.map((version, at) => {
		const kept = record.setup.versions[at];
		return (
			kept && onItsCases(records, record, kept, version, each.comparisons, keep)
		);
	});
	const inComparisons = new Map(
		byCase.flatMap((its) => (its ? [...its.covered.its] : [])),
	);
	const { stoppedEarly, comparisons: ofStopped } = named(
		stoppedShown(records, record, keep),
	);
	return {
		...each,
		comparisons: each.comparisons.map((comparison) => ({
			...comparison,
			...(ofStopped.find(({ n }) => n === comparison.n) ??
				inComparisons.get(comparison.n)),
		})),
		...(stoppedEarly.length ? { stoppedEarly } : {}),
		checkout: sameFolderIn(
			dirname(record.setup.file.path),
			records.project.folder,
		),
		...casesShown(records, record),
		// by their place: shown, a version may go by the experiment's own number
		versions: each.versions.map((version, at) => {
			const its = byCase[at];
			if (!its) return version;
			const { perCase, covered } = its;
			const { own } = covered;
			const { confirmation, ...rest } = version;
			return {
				...rest,
				...(confirmation === undefined || own.confirming
					? {}
					: { confirmation }),
				...own,
				...(perCase ? { perCase } : {}),
			};
		}),
		...(nextToCome ? { nextToCome } : {}),
		...(now ? { now } : {}),
	};
}

/** What the runs, the spend and the budget decide of an experiment, beside what is kept of it: by what each stands at. */
function withItsRuns(
	records: RecordsReader,
	record: ExperimentRecord,
	{ now, nextToCome, everyCase, ...each }: OverviewExperiment,
	kept: KeptReading,
	/** What the runs stand at: which there are, and every write of them. */
	runs: { made: string; written: string },
): OverviewExperiment {
	const yourTurn = yourTurnOf(records, record);
	const filled = kept("the runs of its cases", () =>
		runsFilling(records, record),
	);
	const unnamed = kept(
		"threads unnamed",
		() => threadsUnnamed(records, record, filled),
		[runs.written],
	);
	const readOpenings = () => openingsOf(records, record);
	const there = kept("openings", readOpenings, [runs.made]);
	// one still to be written is looked for again
	const openings = there.includes("")
		? kept("openings, some to come", readOpenings, [runs.written])
		: there;
	return {
		...each,
		everyCase: everyCase.map(({ opens: _, ...listed }, at) => {
			const opens = openings[at];
			return { ...listed, ...(opens === undefined ? {} : { opens }) };
		}),
		...(unnamed ? { unnamed } : {}),
		...(nextToCome ? { nextToCome } : {}),
		...(yourTurn ? { yourTurn } : {}),
		...(now ? { now } : {}),
	};
}

/** Whether the versions take the names each experiment shows them by, or stay in those the records keep. */
type NamedAs = "shown" | "kept";

/** Reads any of the experiments with its versions named so, before what its cases and its runs add. */
function shownAmong(
	records: RecordsReader,
	all: readonly ExperimentRecord[],
	namedAs: NamedAs,
) {
	const keptBy = experimentsKept(records, all);
	const numbering = namedAs === "shown" && numberingOf(records, all);
	return (record: ExperimentRecord) => {
		const kept = keptBy(record);
		const asKept = shownOnce(records, record, kept);
		return {
			kept,
			its: forExperiment(records, record),
			shown: numbering ? numbering(record, asKept, kept) : asKept,
		};
	};
}

/** Reads any of the experiments whole, `all` of them those the records hold. */
function wholeAmong(
	records: RecordsReader,
	all: readonly ExperimentRecord[],
	namedAs: NamedAs,
): (record: ExperimentRecord) => OverviewExperiment {
	const shownOf = shownAmong(records, all, namedAs);
	const runs = { made: records.runsMadeMark(), written: records.runsMark() };
	return (record) => {
		const { kept, its, shown } = shownOf(record);
		const whole = kept(
			`with its cases, versions as ${namedAs}`,
			() =>
				withItsCases(
					its,
					record,
					shown,
					kept,
					namedAs === "shown"
						? (added) =>
								JSON.parse(
									versionNumbersOf(records, record).shown(
										JSON.stringify(added),
									),
								)
						: undefined,
				),
			[shown],
		);
		return withItsRuns(its, record, whole, kept, runs);
	};
}

/** Every experiment whole, newest first. */
function experimentsWhole(
	records: RecordsReader,
	namedAs: NamedAs,
): OverviewExperiment[] {
	const all = records.experiments.list();
	return all.map(wholeAmong(records, all, namedAs));
}

/** What an experiment's comparisons hold, read one at a time: all a page of one of them, or of a version, is long over. */
async function readComparisonsAhead(
	records: RecordsReader,
	n: number,
	pause: Pause,
): Promise<void> {
	for (const each of records.comparisons.numbersOf(n)) {
		await pause();
		records.atOneMoment(() => records.comparisons.drawn(each));
	}
}

/** What an experiment is read from at a moment. */
interface AtThisMoment {
	records: RecordsReader;
	all: readonly ExperimentRecord[];
	record: ExperimentRecord;
}

type Parts = (now: AtThisMoment) => (() => unknown)[];

const comparisonParts = (
	records: RecordsReader,
	record: ExperimentRecord,
	kept: KeptReading,
) =>
	comparisonsShown(records, besideItselfOf(records, record)).map(
		(each) => () => comparisonShownOnce(records, record, each, kept),
	);

const versionParts = (
	records: RecordsReader,
	record: ExperimentRecord,
	{ versions, comparisons }: ExperimentShown,
	kept: KeptReading,
) =>
	versions.flatMap((version, at) => {
		const name = record.setup.versions[at];
		return name
			? [() => onItsCases(records, record, name, version, comparisons, kept)]
			: [];
	});

/** It with its stopped versions among the others; none where none was. */
const withStoppedNow = ({ records, all, record }: AtThisMoment) =>
	record.setup.stopped && {
		its: forExperiment(records, record),
		whole: withStopped(record),
		kept: keptOfStopped(experimentsKept(records, all)(record)),
	};

/**
 * An experiment whole, in the parts it keeps by themselves, each step from those before it: its comparisons, its versions
 * on their cases, the same with its stopped ones, then all of it.
 */
const STEPS_OF_WHOLE: readonly Parts[] = [
	({ records, all, record }) =>
		comparisonParts(
			forExperiment(records, record),
			record,
			experimentsKept(records, all)(record),
		),
	({ records, all, record }) => [
		() => shownAmong(records, all, "shown")(record),
	],
	({ records, all, record }) => {
		const { its, shown, kept } = shownAmong(records, all, "shown")(record);
		return versionParts(its, record, shown, kept);
	},
	(now) => {
		const stopped = withStoppedNow(now);
		return stopped
			? comparisonParts(stopped.its, stopped.whole, stopped.kept)
			: [];
	},
	(now) => {
		const stopped = withStoppedNow(now);
		return stopped
			? [() => shownOnce(stopped.its, stopped.whole, stopped.kept)]
			: [];
	},
	(now) => {
		const stopped = withStoppedNow(now);
		if (!stopped) return [];
		const { its, whole, kept } = stopped;
		return versionParts(its, whole, shownOnce(its, whole, kept), kept);
	},
	({ records, all, record }) => [
		() => wholeAmong(records, all, "shown")(record),
	],
];

/** As long as a few parts are worked out before the others are let in: finding what is left to do costs some of it. */
const PARTS_MS = 30;

/** Each part of a step, those of one moment together: what moved since the last is found again with them. */
async function readPartsAhead(
	partsNow: () => (() => unknown)[],
	records: RecordsReader,
	pause: Pause,
): Promise<void> {
	let done = 0;
	let isOver = false;
	while (!isOver) {
		await pause();
		records.atOneMoment(() => {
			const until = performance.now() + PARTS_MS;
			const parts = partsNow();
			do parts[done++]?.();
			while (done < parts.length && performance.now() < until);
			isOver = done >= parts.length;
		});
	}
}

/**
 * An experiment worked out and kept, unless it is already, a piece at a time: what its comparisons hold, what each comes
 * to, then the experiment from them. Each piece is kept under what it was read from, so one that something moved since is
 * read again, never put beside the others.
 */
async function readOneAhead(
	records: RecordsReader,
	n: number,
	pause: Pause,
): Promise<void> {
	const asItStands = () => {
		const all = records.experiments.list();
		return { all, record: all.find((each) => each.n === n) };
	};
	const { all, record } = asItStands();
	if (!record || !hasMoved(records, all, record)) return;
	await readComparisonsAhead(records, n, pause);
	const its = forExperiment(records, record);
	const pieces = [
		() => stateOf(its, record),
		...records.comparisons.numbersOf(n).map((each) => () => {
			CompareReading.readAhead(its, each);
			const comparison = its.comparisons.get(each);
			if (comparison?.setup.files) judgingTimedOf(its, [comparison]);
		}),
	];
	for (const piece of pieces) {
		await pause();
		records.atOneMoment(piece);
	}
	for (const partsOf of STEPS_OF_WHOLE)
		await readPartsAhead(
			() => {
				const now = asItStands();
				return now.record
					? partsOf({ records, all: now.all, record: now.record })
					: [];
			},
			records,
			pause,
		);
}

/** What its list draws of an experiment, none of it reworded (page-apart#D5). */
const listedOf = ({
	questions,
	recorded,
	everyCase,
	unnamed,
	now,
	comparisons,
	versions,
	...its
}: OverviewExperiment): ExperimentListed => ({
	...lineOf(its),
	questions,
	recorded,
	everyCase,
	...(unnamed ? { unnamed } : {}),
	...(now ? { now } : {}),
	comparisons: comparisons.map(({ n, b }) => ({ n, b })),
	versions: versions.map(
		({
			name,
			original,
			judgedAnew,
			confirmation,
			confirming,
			result,
			unjudged,
			progress,
		}) => ({
			name,
			original,
			...(judgedAnew === undefined ? {} : { judgedAnew }),
			...(confirmation === undefined ? {} : { confirmation }),
			...(confirming ? { confirming: {} } : {}),
			...(result === undefined ? {} : { result }),
			...(unjudged ? { unjudged } : {}),
			...(progress ? { progress } : {}),
		}),
	),
});

/** An experiment in its line alone. */
const lineOf = ({
	n,
	question,
	phase,
	at,
	ended,
	best,
	doing,
	stage,
}: ExperimentLine): ExperimentLine => ({
	n,
	question,
	phase,
	at,
	...(ended ? { ended } : {}),
	...(best ? { best } : {}),
	...(doing ? { doing } : {}),
	...(stage ? { stage } : {}),
});

/** An experiment with its versions in its own numbering (T16). */
function numberingOf(
	records: RecordsReader,
	all: readonly ExperimentRecord[],
): (
	record: ExperimentRecord,
	shown: ExperimentShown,
	kept: KeptReading,
) => ExperimentShown {
	const untried = versionsUntried(records, all);
	return (record, shown, kept) => {
		const text = kept("as text", () => JSON.stringify(shown), [shown]);
		// beyond its own versions, those it says the name of
		const said = untried.filter(({ name }) => text.includes(name));
		return kept(
			"in its own numbering",
			() => JSON.parse(versionNumbersOf(records, record).shown(text)),
			[shown, said.map(({ name, commit }) => `${name} ${commit}`).join()],
		);
	};
}

/** The brief's lines of the experiment open in a place: its stage, its judge files waiting. */
function runningLines(records: RecordsReader): string[] {
	const running = records.experiments.running();
	const stage = running && Overview.stageNow(records);
	const busy = WorkNow.isUnderway(records);
	// SH3-3: the experiment's own numbering, as show says its versions (T16)
	const { shown } = versionNumbersOf(records, running);
	const newest = running?.setup.versions.at(-1);
	// at rest, its newest version's result is what stands there
	const partial =
		running && newest && !busy && newest !== originalIn(records, running)
			? partialMarkOf(records, running, newest)
			: undefined;
	const stateWord =
		running &&
		Overview.stateWordOf(records, { n: running.n, phase: "running" }, stage);
	return running
		? [
				[
					// V5-m12: halted, `stopped` is said once, by the state word; its words and cause follow bare
					`experiment exp:${running.n} ${stateWord}: ${stateWord === "stopped" ? stage?.words.replace(/, stopped$/, "") : (stage?.words ?? "nothing under way")}${busy ? soFarWords(stage?.times) : ""}`,
					...(stage?.halt ? [stage.halt.cause] : []),
					...(stage?.waiting ? [stage.waiting] : []),
				]
					.map(shown)
					.join(" · "),
				// its own line: which version, and the stage above stays as the page has it
				...(partial ? [shown(`  ${newest} · ${partial}`)] : []),
			]
		: [];
}

export const Overview = {
	/** What goes on on an experiment now, as the page is told it (S40.2). */
	nowOf: (
		records: RecordsReader,
		record: ExperimentRecord,
	): NowDoing | undefined =>
		nowDoing(records, record, experimentShown(records, record)),
	/** Every one whole, its versions under the names the records keep. */
	of: (
		records: RecordsReader,
	): { experiments: OverviewExperiment[]; setups?: ExperimentSetup[] } => {
		const setups = setupsOf(records);
		return {
			experiments: experimentsWhole(records, "kept"),
			...(setups.length ? { setups } : {}),
		};
	},
	/** Every one as its list draws it, newest first, its versions in its own numbering. */
	listed: (records: RecordsReader): ExperimentListed[] =>
		experimentsWhole(records, "shown").map(listedOf),
	/**
	 * What `listed` or `shown` is about to read, worked out ahead with others let in between its pieces (page-apart#D6):
	 * of every experiment, or of `n` alone. What moved since its piece is the answer's own to read again, as ever.
	 */
	readAhead: async (
		records: RecordsReader,
		pause: Pause,
		n?: number,
	): Promise<void> => {
		const asked =
			n === undefined ? records.experiments.list().map((each) => each.n) : [n];
		for (const each of asked) {
			await pause();
			await readOneAhead(records, each, pause);
		}
	},
	readComparisonsAhead,
	/** One, whole, its versions in its own numbering; none when it is gone. */
	shown: (
		records: RecordsReader,
		n: number,
	): OverviewExperiment | undefined => {
		const all = records.experiments.list();
		const record = all.find((each) => each.n === n);
		return record && wholeAmong(records, all, "shown")(record);
	},
	/** G-2: the experiments alone, read from their own tables; the setups apart, their spend read from the records. */
	experimentsOf: experimentsShown,
	setupsOf,
	/** How many lines `of` lists, experiments and setups alike, counted without reading them: the rail's count (D1-11). */
	lineCount: (records: RecordsReader): number =>
		records.experiments.count() + setupsHeld(records).length,
	/**
	 * D1-2, V8-9, D5-1: the experiment's state word, one for show's head and the brief, true to the page's stage: `running`
	 * only while a line is at work on it; with none, `stopped` while its line stands halted or its stage was left short
	 * (the page's `, stopped`), else `idle`, as the page's list says one another experiment took the place of; finished,
	 * its phase.
	 */
	stateWordOf: (
		records: RecordsReader,
		state: Pick<ExperimentState, "n" | "phase" | "ended">,
		stage: ExperimentStage | undefined,
	): string => {
		if (endedAs(records, state) === "stopped") return "idle";
		if (state.phase !== "running") return state.phase;
		if (WorkNow.isUnderway(records) && !stage?.halt) return "running";
		return stage?.halt || stage?.words.endsWith(STOPPED_SHORT)
			? "stopped"
			: "idle";
	},
	/**
	 * The line next where it stands, show's and the brief's first: V2-29 the judging panel's while judge files wait; none
	 * else.
	 */
	nextLineOf: (stage: ExperimentStage | undefined): string | undefined =>
		stage?.waiting ? "gbench judge --panel" : undefined,
	/** Where an experiment stands, in the words the page shows: its stage under way, what stopped it, or how it ended. */
	stageIn: (
		records: RecordsReader,
		experiment: ExperimentRecord,
	): ExperimentStage =>
		experimentShown(records, experiment).stage as ExperimentStage,
	/** How `finish` ended it, in its stage's words (`finished · v2 confirmed`); none while it runs or once another start stopped it. */
	finishedWordsOf: (
		records: RecordsReader,
		experiment: ExperimentRecord,
	): string | undefined => {
		const state = stateOf(records, experiment);
		const ended = endedAs(records, state);
		return ended === "finished" ? endedStage(state, ended)?.words : undefined;
	},
	/** Where the running experiment stands, in the words the page shows; none when none runs. */
	stageNow: (records: RecordsReader): ExperimentStage | undefined => {
		const running = records.experiments.running();
		return running && experimentShown(records, running).stage;
	},
	/**
	 * The brief's lines of the experiment side (T116d): `instance: idle` or `instance: busy · exp:3, below`, then the
	 * running experiment's stage and its judge files waiting, `experiment exp:3 running: judging v2 · 18 of 24 replays judged · 4
	 * judge files waiting`.
	 */
	briefLines: (records: RecordsReader): string[] => {
		const [own, ...beside] = inEveryPlace(records);
		const open = beside.filter(
			(its) => its.experiments.running() || WorkNow.isUnderway(its),
		);
		const all = [...(own ? [own] : []), ...open];
		// one state for the bench, then each open experiment's own lines
		const busy = all.flatMap((its) =>
			WorkNow.isUnderway(its)
				? [
						its.experiments.running()
							? `exp:${its.experiments.running()?.n}, below`
							: WorkNow.doing(its) || "an experiment's line",
					]
				: [],
		);
		return [
			busy.length ? `instance: busy · ${busy.join("; ")}` : "instance: idle",
			...all.flatMap(runningLines),
		];
	},
	/** Changes when what it says may have: the records, what a line is doing, or a minute more of it. */
	markOf: (records: RecordsReader): string =>
		`${records.project.recordsFolder}\n${records.changeMark()}\n${workMarkOf(records)}`,
	lineOf,
};
