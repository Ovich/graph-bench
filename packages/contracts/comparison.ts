// A comparison as `show compare:<n> --json` and the page read it (node-replay §3 compare): two versions of an experiment
// judged on the same cases, criterion by criterion, with no overall winner.
import type { CriterionGrader, NodesNamed, ThresholdStanding } from "./rubric";

/** A mean over the cases and its 95 % interval, never zero-width; a difference's is unbounded (±Infinity) on one case. */
export interface CaseInterval {
	value: number;
	low: number;
	high: number;
}

/** How the second version stands against the first on one criterion; under 5 cases, "too few cases" (node-replay#D16). */
export type CriterionStanding =
	| "better"
	| "worse"
	| "no clear difference"
	| "too few cases"
	| "not judged yet"
	/** NEW-19: every pair identical, tied without a judge: no win rate, no interval. */
	| "tied";

/** A guardrail's state: breached when the second version is clearly worse on it (sign test, 5 %). */
export type GuardrailState = "held" | "breached" | "not checked";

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
	/** The cases the verdict is read on: those with an answer on both sides. */
	n: number;
	/** NEW-19: every pair's two outputs identical, settled tied without a judge: how many pairs. */
	identical?: number;
	/** Pairwise: the second version's win rate over the cases, its interval from how far they differ. */
	winRate?: CaseInterval;
	/** Single: grade points, second minus first; programmatic: pass rate, second minus first; a t interval, variance floored. */
	difference?: CaseInterval;
	/** Each side's mean grade (single) or pass rate (programmatic). */
	sides?: { a: number; b: number };
	standing: CriterionStanding;
	threshold?: { a: ThresholdStanding; b: ThresholdStanding };
	guardrail?: GuardrailState;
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
	files: JudgeFileState[];
	verdicts: CriterionVerdict[];
	/** The number of the rubric that judged it, and of the one in force: never read again under another. */
	rubric: number;
	rubricNow: number;
	/** The confidence its intervals are at: 0.95, or stricter on a later look, or with several versions and no test cases. */
	confidence: number;
	/** Drawn when win rates were read by Wilson's wider interval: they stay as shown. */
	isOlderWinRate?: true;
	/** The versions tried when it was drawn, the original aside, and those tried since: an earlier verdict is never read again. */
	tried?: number;
	/** How often one of them, no better, reads better on a criterion by chance: `1 in 13`; on the tuning cases only. */
	byChance?: string;
	triedSince?: number;
	/** On the test cases: which look at them this was. */
	look?: number;
	/** A confirmation on samples of the tuning cases no comparison had read, the experiment having no test cases. */
	isFresh?: true;
	/** Against the original: the same version against the one it was made from, once compared. */
	beside?: { version: string; n: number; verdicts: CriterionVerdict[] };
	leftOut: { sample: string; reading: string; why: string }[];
	checksFailed: string[];
	/** Per version, its samples of an older commit left out of the draw: one comparison, one code a version (FIX8). */
	olderLeftOut?: { version: string; commit: string; samples: number }[];
	/** Drawn before that rule: a version whose samples here span commits, each short; shown as a warning. */
	mixedCommits?: { version: string; commits: string[] }[];
}
