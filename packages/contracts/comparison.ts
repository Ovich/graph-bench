// A comparison as `show compare:<n> --json` and the page read it (node-replay §3 compare): two versions of an experiment
// judged on the same cases, criterion by criterion, with no overall winner.
import { type CriterionGrader, scoreOf } from "./rubric";

/** A mean over the cases and its 95 % interval, never zero-width; a difference's is unbounded (±Infinity) on one case. */
export interface CaseInterval {
	value: number;
	low: number;
	high: number;
}

/** The usual confidence of a verdict's interval. */
export const CONFIDENCE = 0.95;

/** The confidence tuning cases are read at: the usual; with no test cases to confirm on, its doubt shared over the versions tried. */
export const tuningConfidence = (isChecked: boolean, tried: number): number =>
	isChecked ? CONFIDENCE : 1 - (1 - CONFIDENCE) / Math.max(1, tried);

/**
 * The fewest cases a verdict is read on at a confidence, those of one thread or one input counting as one: so many that winning
 * them all by luck, 1 in 2^n, is as rare as the interval promises on one side. 6 at 95 %, 7 at 97.5 %, 8 at 98.75 %.
 */
export const leastCasesAt = (confidence: number): number =>
	Math.ceil(Math.log2(2 / (1 - confidence)) - 1e-9);

/** `12 cases`, or `9 cases from 2 threads` when a thread, or one input, gives several: a verdict counts the threads. */
export const casesText = (cases: number, counted: number): string =>
	`${cases} ${cases === 1 ? "case" : "cases"}${counted === cases ? "" : ` from ${counted} thread${counted === 1 ? "" : "s"}`}`;

/** `9 cases from 2 threads: a result needs 6, record 4 more conversations`; nothing when there are enough. */
export function tooFewText(
	cases: number,
	counted: number,
	needed: number,
): string | undefined {
	const more = needed - counted;
	return more > 0
		? `${casesText(cases, counted)}: a result needs ${needed}, record ${more} more conversation${more === 1 ? "" : "s"}`
		: undefined;
}

/** `+16`, `−4` in the one score unit; a small change never written as none, `+0.4`; float noise and −0 read `0`. */
export function signedScore(score: number): string {
	const shown = Math.round(score) || Math.round(score * 10) / 10 || 0;
	return shown > 0 ? `+${shown}` : String(shown).replace(/^-/, "−");
}

/** What a score is read from: its grader, and whether it is a win rate. */
interface Scored {
	grader: CriterionGrader;
	winRate?: CaseInterval;
}

/** V6-2: one value of a verdict's interval in the one score unit (`+48`, `−10`), `?` for an end not read. */
export const scoreWordOf = (
	{ grader, winRate }: Scored,
	value: number,
): string =>
	Number.isFinite(value)
		? signedScore(scoreOf(grader, Boolean(winRate), value))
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
	verdict: Scored & { difference?: CaseInterval },
): string | undefined {
	const interval = verdict.winRate ?? verdict.difference;
	return (
		interval &&
		`score ${scoreWordOf(verdict, interval.value)}, interval ${scoreSpanWordsOf(verdict, interval)}`
	);
}

/** W-8, W-9: a result inside the original's own spread, plainly, as show and the page both say it after `can't tell: `:
 * `+16 is inside the +2 to +75 the original scores against itself`; none before the spread or the result is read. */
export function insideSpreadWordsOf(verdict: {
	grader: CriterionGrader;
	winRate?: CaseInterval;
	difference?: CaseInterval;
	spread?: { low: number; high: number };
}): string | undefined {
	const interval = verdict.winRate ?? verdict.difference;
	const { spread } = verdict;
	if (!interval || !spread) return undefined;
	return `${scoreWordOf(verdict, interval.value)} is inside the ${scoreSpanWordsOf(verdict, spread)} the original scores against itself`;
}

/** C3-2-13: a verdict whose version gave the original's outputs, as show and the page both say it. */
export const identicalOutputsWordsOf = ({
	count,
	of,
}: {
	count: number;
	of: number;
}): string =>
	`the version's outputs are identical to the original's on ${count} of ${of} cases: the change did not reach the output`;

/** V5-4: why a result on too few cases can't tell, as show and the page both say it: `0 of 6 cases up, 0 down; a result
 * needs 7`, `6 conversations; a result needs 7` before any interval, `nothing to read on any case`. `unit` as counted. */
export function tooFewReasonOf(
	verdict: {
		n: number;
		moved: { up: number; down: number };
		needed: number;
		winRate?: unknown;
		difference?: unknown;
	},
	unit: string,
): string {
	const { n, moved, needed } = verdict;
	if (!n) return "nothing to read on any case";
	const counted =
		verdict.winRate || verdict.difference
			? `${moved.up} of ${n} ${unit} up, ${moved.down} down`
			: `${n} ${unit}`;
	return `${counted}; a result needs ${needed}`;
}

/**
 * What a verdict counts in, as its comparison's state decides it (compare/comparison-state.ts): cases where each
 * conversation is one, on the cases worked on; conversations held back for a look or made anew to confirm, always.
 */
export type VerdictUnit = "case" | "conversation";

/** `cases`, `conversation`: the unit, as many as the verdict counts; one that names none counts cases. */
export const unitWordsOf = ({
	n,
	unit = "case",
}: {
	n: number;
	unit?: VerdictUnit;
}): string => (n === 1 ? unit : `${unit}s`);

/** What a question's verdict is told from, show's and the page's alike. */
interface QuestionTold {
	standing: CriterionStanding;
	n?: number;
	unit?: VerdictUnit;
	moved?: { up: number; down: number };
	needed?: number;
	winRate?: unknown;
	difference?: unknown;
	identicalCases?: { count: number; of: number };
}

/** V5-4: why a result on too few cases can't tell, in the unit it counts (`0 of 6 cases up, 0 down; a result needs 7`);
 * none for any other, or without its counts. */
export function tooFewWordsOf(verdict: QuestionTold): string | undefined {
	const { standing, n, moved, needed } = verdict;
	if (standing !== "too few cases" || n === undefined || !moved || !needed)
		return undefined;
	return tooFewReasonOf(
		{ ...verdict, n, moved, needed },
		unitWordsOf({ n, unit: verdict.unit }),
	);
}

/**
 * A question's verdict in the one sentence show and the page both say (NEW-19, V5-4, C3-2-13): every output the same, too
 * few cases and why, else `counted` as each says what moved, in the unit it counts; whole, with the cases the version gave
 * the original's outputs on, `brief` without them. `told` frames what is said without a count (the page: `same on kind: `).
 */
export function verdictWordsOf(
	verdict: QuestionTold,
	{
		brief = false,
		counted,
		told = (said) => said,
	}: {
		brief?: boolean;
		counted: (unit: string) => string;
		told?: (said: string) => string;
	},
): string {
	const { identicalCases } = verdict;
	const sameOutputs =
		identicalCases && !brief
			? identicalOutputsWordsOf(identicalCases)
			: undefined;
	if (verdict.standing === "tied")
		return told(sameOutputs ?? "the same output on every case");
	const tooFew = tooFewWordsOf(verdict);
	const moved = tooFew
		? told(tooFew)
		: counted(unitWordsOf({ n: verdict.n ?? 0, unit: verdict.unit }));
	return sameOutputs ? `${moved} · ${sameOutputs}` : moved;
}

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
 * The word for a question's verdict; one not judged yet, or on too few cases, can't tell. Same only on identical outputs
 * or an interval near no change (T51); one inside the A/A spread is never better or worse, and can't tell unless that.
 */
export function standingWordOf(
	verdict: {
		standing: CriterionStanding;
		guardrail?: GuardrailState;
		withinSpread?: true;
	} & Parameters<typeof isNearNone>[0],
): StandingWord {
	const { standing, guardrail, withinSpread } = verdict;
	if (standing === "tied") return "same";
	if (!withinSpread && (standing === "worse" || guardrail === "breached"))
		return "worse";
	if (!withinSpread && standing === "better") return "better";
	// a breached guard inside the A/A spread is never "same" (T97 #5)
	if (standing !== "no clear difference" || guardrail === "breached")
		return "can't tell";
	if (guardrail === "no drop seen") return "no loss seen";
	return isNearNone(verdict) ? "same" : "can't tell";
}

/** V6-1: a question no judgment has reached yet, as show, the experiment's version line and the page say it: no verdict word. */
export const TO_JUDGE = "to judge";

/** A question's word: its verdict's, or `to judge` while not judged yet. */
export type QuestionWord = StandingWord | typeof TO_JUDGE;

export const questionWordOf = (
	verdict: Parameters<typeof standingWordOf>[0],
): QuestionWord =>
	verdict.standing === "not judged yet" ? TO_JUDGE : standingWordOf(verdict);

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
	/** Those cases, and how many of what it counts a verdict needs. */
	cases: number;
	/** What `n` counts, as its comparison's state decides it; none on a verdict read outside one (`Compare.readOn`). */
	unit?: VerdictUnit;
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
	/**
	 * T14: how far the original against itself moved on it (the A/A comparison's interval), in `winRate`'s or
	 * `difference`'s unit; none before that comparison reads one.
	 */
	spread?: { low: number; high: number };
	/** Its result lies inside that spread: what noise alone gives, never better or worse. */
	withinSpread?: true;
	/** Read on a round's waves so far (`ComparisonState.wave`, not complete): never better or worse. */
	partial?: true;
}

/** A judge's file: what it holds and how far its answers are in. */
export interface JudgeFileState {
	path: string;
	answers: string;
	reading: string;
	items: number;
	answered: number;
}

/** `v2: 24 replays ran too long`. */
export const tooLongText = (each: {
	version: string;
	replays: number;
}): string =>
	`${each.version}: ${each.replays} ${each.replays === 1 ? "replay" : "replays"} ran too long`;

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

/** A comparison drawn on a round's waves so far: wave `k` of `of`; `counted`, the conversations whose pairs are all judged,
 * the only ones its verdicts read. */
export interface ComparisonWave {
	k: number;
	of: number;
	complete: boolean;
	counted: string[];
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
	/** The cases they are of, and the threads those come from. */
	cases: number;
	threads: number;
	files: JudgeFileState[];
	/** W-15: the judgments in, of those its files ask (each file's answers counted up to its items): every one in once
	 * `done` reaches `of`. */
	judgments: { done: number; of: number };
	verdicts: CriterionVerdict[];
	/** The number of the rubric that judged it, and of the one in force: never read again under another. */
	rubric: number;
	rubricNow: number;
	/** The confidence its intervals are at: 0.95, or stricter on a later look, or with several versions and no test cases. */
	confidence: number;
	/** Which judging of the same samples by the same rubric, or try at confirming on fresh ones, from the second on: each is read stricter. */
	judging?: number;
	/** The versions tried when it was drawn, the original aside, and those tried since: an earlier verdict is never read again. */
	tried: number;
	/** How often one of them, no better, reads better on a criterion by chance: `1 in 13`; on the tuning cases only. */
	byChance?: string;
	triedSince?: number;
	/** On the test cases: which look at them this was, and the other experiments that had looked. */
	look?: number;
	lookedIn?: number[];
	/** A confirmation on samples of the tuning cases no comparison had read, the experiment having no test cases. */
	isFresh?: true;
	/** Against the original: the same version against the one it was made from, once compared. */
	beside?: { version: string; n: number; verdicts: CriterionVerdict[] };
	/** Cases the verdicts lack: by version, not replayed whole; by criterion, neither side usable, `why`. */
	missing?: MissingCases[];
	/** Replays of a version that ran past the time limit until then: not counted, though later ones took their place. */
	tooLong?: { version: string; replays: number }[];
	/** A version's samples that failed, of those compared, and each reason: they count as the worst there is. */
	failures?: { version: string; failed: number; of: number; why: string[] }[];
	/** Answers a judge gave without reading its file whole: not counted, their items handed out again smaller (T49). */
	handedSmaller?: number;
	/** Items still read partly after every smaller hand-out: never counted, by question and case (T49). */
	unreadWhole?: { reading: string; case: string }[];
	leftOut: { sample: string; reading: string; why: string }[];
	checksFailed: string[];
	/** Drawn after a wave of a round (sequential-testing §2.6); absent on a comparison of whole versions. */
	wave?: ComparisonWave;
}
