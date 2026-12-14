// An experiment as versions, comparisons and decisions (the compare spec): what `GET /api/experiments/:id/comparisons` and
// `GET /api/comparisons/:n` answer. Every number is worked out by the bench from the judges' picks; a reader of these adds,
// subtracts and averages nothing. Side `a` is the version that was compared, `b` what it was compared with.
import type { LabFileChange } from ".";

/** What names a version in these answers: `original`, or a key of its words. Never shown: a version's `name` is. */
export type VersionKey = string;
export type Side = "a" | "b";

/** What a grade means, the same for every criterion and every rubric: written into each judge's file, shown to the human. */
export const GRADE_SCALE: readonly (readonly [grade: number, words: string])[] =
	[
		[10, "fully met; a demanding reader would change nothing"],
		[8, "met; one small thing could be better"],
		[6, "met in the main; several things could be better, none is wrong"],
		[4, "a clear fault: part of what the criterion asks is missing or wrong"],
		[2, "not met: wrong, confusing or beside the point"],
	];

/** A mean over the cases and where it lies, at 95 % unless said. */
export interface Interval {
	value: number;
	low: number;
	high: number;
}

/** How far `a` stands from `b`, in grade points of 1 to 10, and the two bare grades it was read from. */
export interface GradeStep extends Interval {
	a: number;
	b: number;
	/** 0 lies outside the interval, at least 6 cases differ, and it is no look. */
	clear: boolean;
	/** The cases it is over: an equal pair counts as no difference, an empty reply has no grade. */
	cases: number;
}

/** A criterion's interval is at 99 %, since up to five are read at once. */
export interface CriterionStep extends GradeStep {
	name: string;
}

/**
 * A difference in words, the same in the CLI and on the page: a sign and one decimal, and a second where one would read as
 * nothing, so that an end that does not reach 0 is never shown as 0.
 */
export function signedGrade(difference: number): string {
	const size = Math.abs(difference);
	const digits = size < 0.05 ? 2 : 1;
	if (size < 0.005)
		return size === 0 ? "0.0" : difference > 0 ? "+0.01" : "−0.01";
	return `${difference > 0 ? "+" : "−"}${size.toFixed(digits)}`;
}

/** Out of how many. */
export interface Count {
	count: number;
	of: number;
}

export type ComparisonVerdict = "better" | "worse" | "not certain";
/** A verdict, or where a look leans: what stands beside a basis. */
export type Finding =
	| ComparisonVerdict
	| "leans better"
	| "leans worse"
	| "leans neither way";

/** A share in percent. An end that is not even never reads as 50, nor one that is not whole as 0 or 100. */
export function sharePercent(share: number): string {
	const whole = Math.round(share * 100);
	const isFalse =
		(whole === 50 && share !== 0.5) ||
		(whole === 0 && share > 0) ||
		(whole === 100 && share < 1);
	return isFalse ? (share * 100).toFixed(1) : `${whole}`;
}

/** What the picks of a finished comparison come to. */
export interface ComparisonNumbers {
	/** From the picks alone; a look's is always `not certain`, its `share` says which way it leans. */
	verdict: ComparisonVerdict;
	/** Why it is `not certain` although even lies outside the interval. */
	openFor?: "few cases" | "pairs without a pick" | "failed sends";
	/** The picks for `a`, 0 to 1, over the cases; even is 0.5. */
	share: Interval;
	cases: number;
	/** Cases that are not even. */
	uneven: number;
	/** Pairs a case, where every case has as many and none lacks a pick. */
	answersEach?: number;
	/** Pairs by how they ended for `a`; `noPick`, left out of every number. */
	pairs: { won: number; lost: number; tied: number; noPick: number };
	/** Absent when every pair was a tie no judge read. */
	grades?: GradeStep;
	criteria: CriterionStep[];
	/** Mean length of the replies, in words. */
	words: Record<Side, number>;
	/** Picks whose winner the same judge graded lower. */
	againstGrades?: Count;
	/** Pairs the judge wrote two different picks for: the first counts. */
	pickedTwice?: number;
	/** How often the longer reply won, of the picks that chose between two lengths. */
	longer?: Count;
	/** The share where both are about as long; only when the longer one wins over 60 %. */
	alike?: { share: number; pairs: number };
	/** How often the reply shown second won. */
	second?: Count;
	/** Same against same alone: how often the two orders of a pair got the same pick. */
	ordersAgree?: Count;
}

/** What the human agreed that a good reply is. */
export interface Rubric {
	/** Its place in `rubrics`, from 1: what a comparison names. */
	n: number;
	criteria: { name: string; asks: string }[];
	/** The project's own instructions to the judge, `coach@3f2a`. */
	judge?: string;
	at: string;
}

/** Someone else's judgment of a version, never its author's: what a decision can rest on. */
export type VersionJudgment =
	/** `found`: what it said of this version. */
	| { on: "comparison"; n: number; look?: true; found: Finding }
	/** Its count on the version, as it stood: a script's count may speak against it. */
	| ({ on: "script"; check: string } & Count)
	| { on: "peer"; by: string }
	| { on: "human" }
	/** It never answered: its failed sends are the evidence, for a drop alone. */
	| { on: "no answer" };

/** `recorded.judged` where nobody but the author is known to have judged: the page counts versions by it. */
export const NO_OTHER_JUDGE = "no other judge on record";

/** What a decision rests on; `recorded`: filed before that was asked, with what is known of who marked the version. */
export type DecisionBasis =
	| VersionJudgment
	| { on: "recorded"; judged: string };

export interface VersionDecision {
	version: VersionKey;
	/** The variant it was filed on. */
	variant: string;
	kind: "go on" | "keep" | "drop";
	/** A keep to confirm, or a decision under `together`: the human has yet to say yes. */
	waits?: true;
	/** The agent's reason. */
	words: string;
	/** The human's words, when they decided. */
	humanWords?: string;
	basis: DecisionBasis;
	/**
	 * On a keep that holds: the version and the original compared on answers that chose nothing. `waiting` until it is done,
	 * and no other version is kept before it without the human's word.
	 */
	confirmed?: "waiting" | { n: number; found: Finding };
	/** The version's newest finished comparison when it was filed, whatever it rests on: the row it stands on. */
	comparison?: number;
	at: string;
}

/** A peer's opinion: it stands beside a decision. */
export interface VersionOpinion {
	by: string;
	kind: "go on" | "keep" | "drop";
	words: string;
	at: string;
}

/** One `--why` on all its cases, or the original. */
export interface ExperimentVersion {
	key: VersionKey;
	/** Its words; `the original` for the requests as recorded. */
	name: string;
	/** Its short name, `v12`, in the order they were first sent; kept once given. Absent on the original. */
	number?: number;
	/** Its newest case's variant: its address is `v:<variant>`. */
	variant: string;
	/** What it was made from, and what that changed; on the newest case. */
	from?: VersionKey;
	changes: LabFileChange[];
	/** When its first request was sent. */
	at: string;
	cases: number;
	/** Answered tries, and how many of them a judge has read. */
	answers: number;
	answersJudged: number;
	/** Tries a script passed, per check. */
	checks: ({ name: string; by: string } & Count)[];
	opinions: VersionOpinion[];
	/** The strongest judgment it has from another than its author: a comparison, a script, a look, a peer; `recorded` for one marked or decided before that was asked. Absent: not judged yet. */
	judged?: DecisionBasis;
	/** A comparison's number: its newest finished one as `a`, a whole one before a look; a `same` and a `fromStart` left out. */
	comparison?: number;
}

/**
 * The human's own judgment of a comparison, beside the judges' and in none of their numbers. While it goes on, from their
 * first pick to their end, no answer to the page has the comparison's `numbers`, its pairs, its words in Activity or a
 * decision on it.
 */
export interface HumanJudging {
	/** Pairs they picked, of those drawn for them. */
	judged: Count;
	/** Once they finished: their picks, and how often they picked as the judges did. */
	found?: { a: number; b: number; ties: number; asJudges: Count; at: string };
}

/** One comparison, finished or not. Its address is `compare:<n>`, a pair's `compare:<n>/<pair>`. */
export interface Comparison {
	n: number;
	at: string;
	a: VersionKey;
	b: VersionKey;
	/** `look`: one pair a case, one judge, no verdict. `same`: a version against itself, which checks the judge. */
	kind: "full" | "look" | "same";
	/** Not the first of these two: on answers none had read. */
	fresh?: true;
	/** One side's answers are those it was kept on, in comparison `n`: its luck is in the numbers. */
	choseBy?: { side: Side; n: number };
	/** Finished comparisons of the same two before this one, looks and other rules for the replies included. */
	earlier?: { n: number; found: Finding }[];
	/** Cases the two share; `numbers.cases` may be fewer. */
	casesShared: number;
	/** A version that was the reference, against the original: how far it is from the start. */
	fromStart?: true;
	/** `Rubric.n`. */
	rubric: number;
	/** Those that judged all their pairs, of those asked. */
	judges: Count;
	/** When the bench last read a judge's picks; absent before the first, and once it is finished. */
	lastPickAt?: string;
	/** The rule of `--replies`, `turn-as-shown@91bc`; absent when the replies are as the API gave them. */
	replies?: string;
	/** Sends that failed and were left out. */
	failed: Record<Side, number>;
	/** Messages that differ between the versions and were kept from the judges, over the cases. */
	messagesLeftOut: number;
	human?: HumanJudging;
	/** Absent while judges are out, and while the human judges. */
	numbers?: ComparisonNumbers;
	/** The newest same against same of the same rubric: how the judge agreed with itself. */
	againstItself?: { n: number } & Count;
}

/** `GET /api/experiments/:id/comparisons`. */
export interface ExperimentComparisons {
	/** What the next versions are compared with, and how it came to be. */
	reference: {
		version: VersionKey;
		by: "start" | "keep" | "against";
		at?: string;
	};
	/** The comparison that says how far the reference is from the original; absent when it was not measured. */
	fromStart?: number;
	/** In the order they were first sent, the original first when it was sent. */
	versions: ExperimentVersion[];
	/** Newest first. */
	comparisons: Comparison[];
	/** Oldest first; a later one on the same version takes its place. A question to the human is none: it is in the chat. */
	decisions: VersionDecision[];
	/** Versions set against another, the original aside: about 1 in 40 looks better by luck alone. */
	versionsCompared: number;
	rubrics: Rubric[];
}

export type PairResult = "won" | "lost" | "tied" | "no pick";

/** A reply as the judge read it. */
export interface ComparedReply {
	/** Its try, `v:<variant>/t:<n>`. */
	address: string;
	/** Its number within its version, in the order they were sent: "v9 call 4". A purge takes an experiment whole, so it stays. */
	call: number;
	sentAt: string;
	/** A comparison before this one has read it. */
	reused?: true;
	text: string;
	/** The agent's, for the human: the judges never saw it. There on both replies of a pair or on neither. */
	translation?: string;
	/** As the API gave it, when `--replies` gave the text. */
	raw?: string;
	words: number;
	/** By criterion, whole numbers; absent when no judge read the pair. */
	grades?: Record<string, number>;
	/** Their mean, rounded by the bench to one decimal (6, 7.3): shown as it is. Absent with them. */
	grade?: number;
}

/** One pair of a finished comparison. */
export interface ComparedPair {
	n: number;
	case: string;
	/** Which of the case's pairs, and of how many. */
	nth: number;
	of: number;
	/** For `a`. */
	result: PairResult;
	/** Which side the judge was shown first. */
	first: Side;
	/** The judge's one sentence; a tie no judge read says so itself. */
	why?: string;
	/** The human's pick, once they finished. */
	human?: { result: Exclude<PairResult, "no pick">; why?: string };
	a: ComparedReply;
	b: ComparedReply;
}

/** What both replies of a case answer: the messages both requests hold, and `--sources`' text. */
export interface CaseFacts {
	messages: { role: string; text: string }[];
	source?: string;
}

/** A pair as the human judges it: two replies and what they answer. Nothing in it names a side, a version, a length or a time. */
export interface BlindPair {
	id: string;
	facts: CaseFacts;
	replies: readonly [BlindReply, BlindReply];
	/** Their pick so far; it can change until they finish. */
	better?: "1" | "2" | "tie";
	why?: string;
}
export interface BlindReply {
	text: string;
	translation?: string;
}

/** `GET /api/comparisons/:n/picks`: what the human judges now; 404 when they do not. */
export interface BlindJudging {
	pairs: BlindPair[];
	left: number;
}

/**
 * `POST /api/comparisons/:n/picks`, the page's one write here; 409 and `{refused}` when it cannot be. `start` draws the pairs, those already `opened` left out,
 * and answers `BlindJudging`; a pick is saved at once and answers how many are `left`; `finish` keeps them; `giveUp` drops
 * them, and all shows again.
 */
export type BlindAct =
	| { act: "start"; opened: number[] }
	| { act: "pick"; id: string; better: "1" | "2" | "tie"; why?: string }
	| { act: "finish" }
	| { act: "giveUp" };

/** `GET /api/comparisons/:n`; `pairs` and `facts` are empty while judges are out, for a pair names its sides. */
export interface ComparisonDetail extends Comparison {
	/** `exp:<n>`. */
	experiment: string;
	names: Record<Side, string>;
	pairs: ComparedPair[];
	/** By case. */
	facts: Record<string, CaseFacts>;
}
