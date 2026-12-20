// A comparison as `show compare:<n> --json` and the page read it (node-replay §3 compare): two versions of an experiment
// judged on the same cases, criterion by criterion, with no overall winner.
import type { CriterionGrader, NodesNamed, ThresholdStanding } from "./rubric";

/** A mean over the cases and its 95 % interval, never zero-width; a difference's is unbounded (±Infinity) on one case. */
export interface CaseInterval {
	value: number;
	low: number;
	high: number;
}

/** The usual confidence of a verdict's interval. */
export const CONFIDENCE = 0.95;

/** The confidence tuning cases are read at: the usual; with no test cases to check a keep, its doubt shared over the versions tried. */
export const tuningConfidence = (isChecked: boolean, tried: number): number =>
	isChecked ? CONFIDENCE : 1 - (1 - CONFIDENCE) / Math.max(1, tried);

/**
 * The fewest cases a verdict is read on at a confidence, those of one thread or one input counting as one: so many that winning
 * them all by luck, 1 in 2^n, is as rare as the interval promises on one side. 6 at 95 %, 7 at 97.5 %, 8 at 98.75 %.
 */
export const leastCasesAt = (confidence: number): number =>
	Math.ceil(Math.log2(2 / (1 - confidence)) - 1e-9);

/** `12 cases`, or `9 cases from 2 threads` when a thread, or one input, gives several: a verdict counts the threads. */
export const casesText = (
	cases: number,
	counted: number,
	unit: "thread" | "run" = "thread",
): string =>
	`${cases} ${cases === 1 ? "case" : "cases"}${counted === cases ? "" : ` from ${counted} ${unit}${counted === 1 ? "" : "s"}`}`;

/** `9 cases from 2 threads: a verdict needs 6, record 4 more threads`; nothing when there are enough. */
export function tooFewText(
	cases: number,
	counted: number,
	needed: number,
	unit?: "run",
): string | undefined {
	const more = needed - counted;
	return more > 0
		? `${casesText(cases, counted, unit)}: a verdict needs ${needed}, record ${more} more ${unit ?? "thread"}${more === 1 ? "" : "s"}`
		: undefined;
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

/**
 * The word for a question's verdict by today's rules; one not judged yet, on too few cases, or settled by older rules,
 * can't tell: what those said stays in what is told beside it.
 */
export function standingWordOf({
	standing,
	guardrail,
	olderRules,
}: {
	standing: CriterionStanding;
	guardrail?: GuardrailState;
	olderRules?: true;
}): StandingWord {
	if (standing === "tied") return "same";
	if (standing === "worse" || guardrail === "breached")
		return olderRules ? "can't tell" : "worse";
	if (standing === "better") return olderRules ? "can't tell" : "better";
	return standing === "no clear difference" && guardrail === "no drop seen"
		? "no loss seen"
		: "can't tell";
}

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

/** One criterion's verdict, read on some of the samples' nodes. */
export interface CriterionVerdict {
	/** The criterion's name; a guardrail read on other nodes than the criterion is `<name>@guardrail`. */
	reading: string;
	criterion: string;
	grader: CriterionGrader;
	nodes: NodesNamed;
	/** Judged items answered, of those given. */
	answered: { count: number; of: number };
	/** What the verdict counts: the threads its cases come from, of those with an answer on both sides. */
	n: number;
	/** One drawn when cases were counted by their run. */
	countedBy?: "run";
	/** Those cases, and how many of what it counts a verdict needs. */
	cases: number;
	needed: number;
	/** Of those counted, how many went up and how many down on it. */
	moved: { up: number; down: number };
	/** A check's: every case that passed before and fails now, at least in part. */
	failsNow?: FailsNow[];
	/** NEW-19: every pair's two outputs identical, settled tied without a judge: how many pairs. */
	identical?: number;
	/** Pairwise: the second version's win rate over the cases, its interval from how far they differ. */
	winRate?: CaseInterval;
	/** Single: grade points, second minus first; programmatic: pass rate, second minus first; a t interval, variance floored. */
	difference?: CaseInterval;
	/** Each side's mean grade (single) or pass rate (programmatic). */
	sides?: { a: number; b: number };
	standing: CriterionStanding;
	/** Read by rules older than today's: it stays as it was shown, and is never marked as a verdict of today. */
	olderRules?: true;
	threshold?: { a: ThresholdStanding; b: ThresholdStanding };
	guardrail?: GuardrailState;
	/** How many of those counted must go down to breach it, as many going up as did; none when it cannot. */
	breaksFrom?: number;
	selfCheck?: SelfCheckMeasure;
	/** Per case, the second version minus the first, lowest first (win share −1 to 1, grade points, or pass rate). */
	deltas: { case: string; delta: number }[];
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
	verdicts: CriterionVerdict[];
	/** The number of the rubric that judged it, and of the one in force: never read again under another. */
	rubric: number;
	rubricNow: number;
	/** The confidence its intervals are at: 0.95, or stricter on a later look, or with several versions and no test cases. */
	confidence: number;
	/** Drawn before today's rules, by which it stays as shown: what was otherwise. */
	olderRules?: string;
	/** Which judging of the same samples by the same rubric, or try at confirming on fresh ones, from the second on: each is read stricter. */
	judging?: number;
	/** The versions tried when it was drawn, the original aside, and those tried since: an earlier verdict is never read again. */
	tried?: number;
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
	leftOut: { sample: string; reading: string; why: string }[];
	checksFailed: string[];
	/** Per version, its samples of an older commit left out of the draw: one comparison, one code a version (FIX8). */
	olderLeftOut?: { version: string; commit: string; samples: number }[];
	/** Drawn before that rule: a version whose samples here span commits, each short; shown as a warning. */
	mixedCommits?: { version: string; commits: string[] }[];
}
