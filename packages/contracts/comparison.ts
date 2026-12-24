// A comparison as `show compare:<n> --json` and the page read it (node-replay §3 compare): two versions of an experiment
// judged on the same cases, criterion by criterion, with no overall winner.
import type { Way } from "./comparison-detail";
import { type CriterionGrader, scoreOf } from "./rubric";

/** A mean over the cases and its 95 % interval, never zero-width; a difference's is unbounded (±Infinity) on one case. */
export interface CaseInterval {
	value: number;
	low: number;
	high: number;
}

/** The usual confidence of a verdict's interval. */
export const CONFIDENCE = 0.95;

/**
 * The fewest cases a verdict is read on at a confidence, those of one thread or one input counting as one: so many that winning
 * them all by luck, 1 in 2^n, is as rare as the interval promises on one side. 6 at 95 %, 7 at 97.5 %, 8 at 98.75 %.
 */
export const leastCasesAt = (confidence: number): number =>
	Math.ceil(Math.log2(2 / (1 - confidence)) - 1e-9);

/** `12 cases`, or `9 cases from 2 threads` when a thread, or one input, gives several: a verdict counts the threads. */
export const casesText = (cases: number, counted: number): string =>
	`${cases} ${cases === 1 ? "case" : "cases"}${counted === cases ? "" : ` from ${counted} thread${counted === 1 ? "" : "s"}`}`;

/** `+16`, `−4` in the one score unit; a small change never written as none, `+0.4`; float noise and −0 read `0`. */
function signedScore(score: number): string {
	const shown = Math.round(score) || Math.round(score * 10) / 10 || 0;
	return shown > 0 ? `+${shown}` : String(shown).replace(/^-/, "−");
}

/** What a score is read from: its grader; judges who pick between two give a win rate, answered yet or not. */
interface Scored {
	grader: CriterionGrader;
}

/** V6-2: one value of a verdict's interval in the one score unit (`+48`, `−10`), `?` for an end not read. */
export const scoreWordOf = ({ grader }: Scored, value: number): string =>
	Number.isFinite(value)
		? signedScore(scoreOf(grader, grader === "pairwise", value))
		: "?";

/** V6-2: two ends in the one score unit, `−43 to +43`: an interval, or the original's spread against itself. */
export const scoreSpanWordsOf = (
	verdict: Scored,
	{ low, high }: { low: number; high: number },
): string => `${scoreWordOf(verdict, low)} to ${scoreWordOf(verdict, high)}`;

/** V6-2: the original's spread against itself, as show and the page say it: `the original against itself −43 to +43`; none
 * before it is read. */
export const spreadWordsOf = (
	verdict: Scored & { spread?: { low: number; high: number } },
): string | undefined =>
	verdict.spread &&
	`the original against itself ${scoreSpanWordsOf(verdict, verdict.spread)}`;

/** V6-2: a result's score and interval as show and compare say them, `score +48, interval +20 to +70`; none before it
 * is read. */
export function scoreRangeWordsOf(
	verdict: Scored & Pick<CriterionVerdict, "winRate" | "difference">,
): string | undefined {
	const interval = verdict.winRate ?? verdict.difference;
	return (
		interval &&
		`score ${scoreWordOf(verdict, interval.value)}, interval ${scoreSpanWordsOf(verdict, interval)}`
	);
}

/** C3-2-13, SH-7: a verdict whose version gave the outputs of what it is judged against, `the original` or `v2`. */
export const identicalOutputsWordsOf = (
	{ count, of }: { count: number; of: number },
	against: string,
): string =>
	`the version's outputs are identical to ${against}'s on ${count} of ${of} cases: the change did not reach the output`;

/** Replays, each beside the one it is paired with, by which way they went; one with no answer yet is in none. */
export type ReplaysWent = Record<Way, number>;

/** Under six conversations, what a question says in place of a word, as show and the page both say it: `8 replays better, 1
 * worse`; why there is none where nothing was read. */
export const fewWordsOf = ({
	replays,
	noVerdict,
}: Pick<CriterionVerdict, "replays" | "noVerdict">): string =>
	noVerdict ??
	(replays && replays.better + replays.same + replays.worse
		? replaysWentWords(replays)
		: "nothing to read on any case");

/** Under six cases, no replay went either way: said so, never `0 better, 0 worse`. */
export const NO_CHANGE = "no change";

/** `8 replays better, 1 worse`; `no change` where none went either way. */
export const replaysWentWords = ({ better, worse }: ReplaysWent): string =>
	better + worse
		? `${better} ${better === 1 ? "replay" : "replays"} better, ${worse} worse`
		: NO_CHANGE;

/** How the second version stands against the first on one criterion; on fewer cases than it needs, "too few cases" (node-replay#D16). */
export type CriterionStanding =
	| "better"
	| "worse"
	| "no clear difference"
	| "too few cases"
	| "not judged yet"
	/** NEW-19: every pair identical, tied without a judge: no win rate, no interval. */
	| "tied";

/**
 * A guardrail, never "held": the cases say a drop is clear, or that none was seen, or that some went down but not clearly
 * more than up; `cannot break` where even every case down would not be clear; `not checked` with no case.
 */
export type GuardrailState =
	| "breached"
	| "no drop seen"
	| "drop not clear"
	| "cannot break"
	| "not checked";

/** A verdict in one word, as the CLI, the report and the page say it. */
export type StandingWord =
	| "better"
	| "worse"
	| "same"
	/** A question that must not worsen, no case down on it: the best it can read, whatever could still hide. */
	| "no loss seen"
	| "can't tell";

/** T51: how near no change, either way in the score unit, an interval must lie to read "same". */
export const SAME_BAND = 10;

/** The interval's two ends within ±SAME_BAND of no change. */
export function isNearNone({
	grader,
	winRate,
	difference,
}: {
	grader?: CriterionGrader;
	winRate?: CaseInterval;
	difference?: CaseInterval;
}): boolean {
	const interval = winRate ?? difference;
	return Boolean(
		grader &&
			interval &&
			[interval.low, interval.high].every(
				(end) => Math.abs(scoreOf(grader, Boolean(winRate), end)) <= SAME_BAND,
			),
	);
}

/**
 * The word for a question's verdict, from its interval alone: the original's spread changes none (runs-cases-waves#D15).
 * One not judged yet, or on too few cases, can't tell. Same only on identical outputs or an interval near no change (T51).
 */
export function standingWordOf(
	verdict: {
		standing: CriterionStanding;
		guardrail?: GuardrailState;
	} & Parameters<typeof isNearNone>[0],
): StandingWord {
	const { standing, guardrail } = verdict;
	if (standing === "tied") return "same";
	if (standing === "worse" || guardrail === "breached") return "worse";
	if (standing === "better") return "better";
	if (standing !== "no clear difference") return "can't tell";
	if (guardrail === "no drop seen") return "no loss seen";
	return isNearNone(verdict) ? "same" : "can't tell";
}

/** A case of it counts, or every answer is in: before that it has no result, no score and no interval; then, what is in's. */
export const hasResult = ({
	answered,
	deltas,
	picked,
	standing,
}: Pick<
	CriterionVerdict,
	"answered" | "deltas" | "picked" | "standing"
>): boolean =>
	standing !== "not judged yet" &&
	(deltas.length > 0 ||
		Boolean(picked?.deltas.length) ||
		answered.count >= answered.of);

/** V6-1: a question no judgment has reached yet, as show, the experiment's version line and the page say it: no verdict word. */
export const NOT_JUDGED = "not judged";

/** A question's word: its verdict's, or `not judged` while not judged yet. */
export type QuestionWord = StandingWord | typeof NOT_JUDGED;

export const questionWordOf = (
	verdict: Parameters<typeof standingWordOf>[0],
): QuestionWord =>
	verdict.standing === "not judged yet" ? NOT_JUDGED : standingWordOf(verdict);

/** Cases missing for a version (`v2`) or on a criterion, or short of samples, of those there are. */
export interface MissingCases {
	who: string;
	cases: string[];
	short: string[];
	of: number;
	why?: string;
}

/** `3 of 9 cases missing, 1 short of samples`; `2 of 9 cases missing, neither side usable`. */
const missingWords = ({
	cases,
	short,
	of,
	why,
}: Omit<MissingCases, "who">): string =>
	[
		cases.length && `${cases.length} of ${of} cases missing`,
		short.length &&
			`${short.length}${cases.length ? "" : ` of ${of} cases`} short of samples`,
		why && "neither side usable",
	]
		.filter(Boolean)
		.join(", ");

/** `v2: 3 of 9 cases missing`. */
export const missingText = ({ who, ...each }: MissingCases): string =>
	`${who}: ${missingWords(each)}`;

/** A case whose check passed more often before than now: `3/3` of its samples, then `0/3`. */
export interface FailsNow {
	case: string;
	before: string;
	now: string;
}

/** A self-check's measure on one criterion; an unmeasured criterion is never failed. */
export interface SelfCheckMeasure {
	measure: "position consistency" | "test-retest";
	/** Pairs picked the same both ways round, or replies graded within one point twice. */
	agreement?: { count: number; of: number };
	state: "holds" | "fails" | "unmeasured";
}

/** One question's verdict, read on some of the samples' nodes. */
export interface CriterionVerdict {
	/** The question's name. */
	reading: string;
	grader: CriterionGrader;
	nodes: string[];
	/** Judged items answered, of those given. */
	answered: { count: number; of: number };
	/** What the verdict counts: the threads its cases come from, of those with an answer on both sides. */
	n: number;
	/** Those cases, none picked by name among them, and how many of what it counts a verdict needs. */
	cases: number;
	needed: number;
	/** Of those counted, how many went up and how many down on it. */
	moved: { up: number; down: number };
	/** A check's: every case that passed before and fails now, at least in part. */
	failsNow?: FailsNow[];
	/** NEW-19: every pair's two outputs identical, settled tied without a judge: how many pairs. */
	identical?: number;
	/** C3-2-13: the cases where every output of the version is identical to the original's, of the cases compared; none
	 * where no case is. */
	identicalCases?: { count: number; of: number };
	/** Pairwise: the second version's win rate over the cases, its interval from how far they differ. */
	winRate?: CaseInterval;
	/** Single: grade points, second minus first; programmatic: pass rate, second minus first; a t interval, variance floored. */
	difference?: CaseInterval;
	/** Each side's mean grade (single) or pass rate (programmatic). */
	sides?: { a: number; b: number };
	standing: CriterionStanding;
	guardrail?: GuardrailState;
	/** How many of those counted must go down to breach it, as many going up as did; none when it cannot. */
	breaksFrom?: number;
	selfCheck?: SelfCheckMeasure;
	/** Per case, the second version minus the first, lowest first (win share −1 to 1, grade points, or pass rate). */
	deltas: { case: string; delta: number }[];
	/** While it counts under six conversations: how its replays went; those on picked cases where it counts none. */
	replays?: ReplaysWent;
	/** The cases picked by name, told beside the verdict, which never counts them (runs-cases-waves#D5). */
	picked?: ReplaysWent & { deltas: { case: string; delta: number }[] };
	/** What it reads, counts and scores is the picked cases' alone: the comparison has no others (runs-cases-waves#D25). */
	isPicked?: true;
	/** Why there is no verdict: its reader or its check found nothing in any output of one side (runs-cases-waves#D11). */
	noVerdict?: string;
	/** On the original against itself, a yes or no question: how many of its replays judged are a yes. */
	yes?: { count: number; of: number };
	/**
	 * T14: how far the original against itself moves on it by chance, in `winRate`'s or `difference`'s unit, at the width of
	 * as many replays as this result has; drawn, it decides nothing. None under six conversations.
	 */
	spread?: { low: number; high: number };
}

/** A judge's file: what it holds and how far its answers are in. */
export interface JudgeFileState {
	path: string;
	answers: string;
	reading: string;
	items: number;
	answered: number;
}

/**
 * T49: `3 answers read partly: …`, and per question the items never read whole, with the `read:` that would let its
 * judges read less.
 */
export function partlyReadTexts({
	handedSmaller,
	unreadWhole = [],
}: Pick<ComparisonState, "handedSmaller" | "unreadWhole">): string[] {
	return [
		...(handedSmaller
			? [
					`${handedSmaller} ${handedSmaller === 1 ? "answer" : "answers"} read partly: handed out again smaller; only whole reads are counted`,
				]
			: []),
		...[...Map.groupBy(unreadWhole, (each) => each.reading)].map(
			([reading, held]) =>
				`${held.length} ${held.length === 1 ? "item" : "items"} couldn't be read whole: not counted (${reading}: ${[...new Set(held.map((each) => each.case))].join(", ")}); name a read: for "${reading}" that gives its judges less`,
		),
	];
}

export interface ComparisonState {
	n: number;
	/** `compare:<n>`. */
	address: string;
	experiment: number;
	a: string;
	b: string;
	/** A version against itself: the judges' own consistency. */
	selfCheck: boolean;
	at: string;
	pairs: number;
	/** The cases counted, and the threads those come from; the picked ones where there are no others. */
	cases: number;
	threads: number;
	/** Its cases picked by name: worked on, never counted. */
	picked?: string[];
	files: JudgeFileState[];
	verdicts: CriterionVerdict[];
	/** The number of the rubric that judged it, and of the one in force: never read again under another. */
	rubric: number;
	rubricNow: number;
	/** The confidence its intervals are at: 0.95, or stricter on a later look or judging. */
	confidence: number;
	/** Which judging of the same samples by the same rubric, from the second on: each is read stricter. */
	judging?: number;
	/** The versions tried when it was drawn, the original aside, and those tried since: an earlier verdict is never read again. */
	tried: number;
	/** How often one of them, no better, reads better on a criterion by chance: `1 in 13`; none where it confirms. */
	byChance?: string;
	triedSince?: number;
	/** Where it confirms: which look at its cases this was, and the other experiments that had looked. */
	look?: number;
	lookedIn?: number[];
	/** Against the original: the same version against the one it was made from, once compared. */
	beside?: { version: string; n: number; verdicts: CriterionVerdict[] };
	/** Cases the verdicts lack: by version, not replayed whole; by criterion, neither side usable, `why`. */
	missing?: MissingCases[];
	/** A version's samples that failed, of those compared, and each reason: they count as the worst there is. */
	failures?: { version: string; failed: number; of: number; why: string[] }[];
	/** Answers a judge gave without reading its file whole: not counted, their items handed out again smaller (T49). */
	handedSmaller?: number;
	/** Items still read partly after every smaller hand-out: never counted, by question and case (T49). */
	unreadWhole?: { reading: string; case: string }[];
	leftOut: { sample: string; reading: string; why: string }[];
	checksFailed: string[];
}
