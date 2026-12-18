// An experiment as versions, comparisons and decisions (the compare spec): what `GET /api/experiments/:id/comparisons` and
// `GET /api/comparisons/:n` answer. Every number is worked out by the bench from the judges' picks; a reader of these adds,
// subtracts and averages nothing. Side `a` is the version that was compared, `b` what it was compared with.
import type { LabFileChange, WizardStep } from ".";
import { dollarsText } from "./amounts";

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

/** Grades of a criterion with anchors: from 1 to 5, one line each, said to its judge and shown to the human. */
export const ANCHORED_MOST = 5;

/** Who grades a criterion (criterion-verdicts T5): an LLM reading both answers and picking, one grading each answer alone, or a script. */
export type Grader = "pairwise" | "single" | "script";

/** A judged criterion of a rubric, as a comparison holds it. */
export interface Criterion {
	name: string;
	asks: string;
	/** A guardrail of the rubric: the version must not be clearly worse on it. */
	guardrail?: true;
	/** Its anchors, grade 1 first: graded 1 to 5 by them; absent, 1 to 10 by the bench's scale. */
	scale?: string[];
	/** Who grades it: the pairwise judge, or a single grader of its own, each reply alone. */
	grader: Exclude<Grader, "script">;
	/** What its single grader is told beside the question. */
	brief?: string;
	/** A bar each side is read against, never blocking a keep: a share of its cases graded `min` or more. */
	threshold?: Threshold;
	/** Replies shown to its judges as examples of a level, beside the anchors (golden-set). */
	examples?: CriterionExample[];
}

/** A reply its judges are shown as an example of a grade on the criterion. */
export interface CriterionExample {
	text: string;
	grade: number;
	why: string;
}

/** A bar: `share` of the cases at `min` or more (a grade), or passing (a programmatic grader, no `min`). */
export interface Threshold {
	min?: number;
	share: number;
}

/** The grades a criterion takes: `1-5` with anchors, else `1-10`. */
export const gradesTaken = ({ scale }: Pick<Criterion, "scale">): string =>
	scale ? `1-${scale.length}` : "1-10";

/** Who grades it, in a word: `judge`, `dedicated judge`. */
export const gradedBy = ({ grader }: Pick<Criterion, "grader">): string =>
	grader === "single" ? "single grader" : "pairwise judge";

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
	/** Cases that differ: under 6 it is never clear. */
	differ: number;
	/** The cases it is over: an equal pair counts as no difference, an empty reply has no grade. */
	cases: number;
}

/** A criterion's interval is at 99 %, since up to five are read at once. */
export interface CriterionStep extends GradeStep {
	name: string;
	/** A guardrail of the rubric: the version must not be clearly worse on it. */
	guardrail?: true;
	/** Who graded it: the pairwise judge, or a single grader, each reply alone. */
	grader: Exclude<Grader, "script">;
	/** Its highest grade where it is not 10: 5, by anchors. */
	top?: number;
	/** Each side read against the rubric's bar; never a verdict's. */
	bar?: Bar;
}

/** Each side against a bar: the replies at it of those graded, and whether the share was met. */
export interface Bar {
	threshold: Threshold;
	a: Count;
	b: Count;
	met: Record<Side, boolean>;
}

/** A script's pass or fail on both sides of a comparison's pairs, run by the bench as it drew them. */
export interface CheckStep {
	name: string;
	/** Samples it passed on each side, of those it could run on. */
	a: Count;
	b: Count;
	guardrail?: true;
	/** The side clearly worse on it, paired by case: even lies outside the 95 % interval of the per-case pass rates. */
	worse?: Side;
	/** Samples it could not run on, for lack of what it reads (sources). */
	unchecked: number;
	/** Cases read on both sides, and those where each side passed less often: what a guardrail's state rests on. */
	byCase?: { of: number; aLower: number; bLower: number };
	/** Each side's pass rate against the rubric's bar. */
	bar?: Bar;
}

/** A guardrail in a word: the side clearly worse on it, or that it could not be told. */
export interface GuardrailWord {
	name: string;
	grader: Grader;
	state: "no worse" | "worse" | "not checked";
	worse?: Side;
}

/** A grader's pick on one criterion of a pair (criterion-verdicts#D2). */
export type CriterionPick = Side | "tie";

/** Whether a criterion's grader agreed with the person's own labels (criterion-verdicts#D4); calibration supplies it. */
export type Trust = "trusted" | "not trusted" | "not calibrated";

/** A guardrail's state on one criterion: the version must not be clearly worse on it. */
export type GuardrailState = "held" | "breached" | "not checked";

/**
 * One criterion's evidence, `a` against `b`, counted on cases (criterion-verdicts#D1, D3): there is no overall pick.
 * `winRate` is `a`'s share of its cases, a tie as half; `ci95` its 95 % interval.
 */
export interface CriterionEvidence {
	criterion: string;
	/** Who answered on it: the pairwise judge, a single grader's anchored grades, or a script. */
	grader: "pairwise" | "single" | "script";
	/** Cases `a` won, tied and lost. */
	wins: number;
	ties: number;
	losses: number;
	cases: number;
	winRate: number;
	ci95: [low: number, high: number];
	guardrail?: GuardrailState;
	trust: Trust;
}

/**
 * A difference in words, the same in the CLI and on the page, one precision for all: a sign and one decimal; what rounds to
 * 0.0 is `0.0`, no sign.
 */
export function signedGrade(difference: number): string {
	const size = Math.abs(difference).toFixed(1);
	// what rounds to nothing is said as nothing, with no sign
	if (size === "0.0") return "0.0";
	return `${difference > 0 ? "+" : "−"}${size}`;
}

/** A comparison's pairs on one case: their picks for `a` (by criterion, each one), and how far apart the two grades stand on it. */
export interface CasePairs {
	case: string;
	/** In the case's order, 1 of 3 first. */
	pairs: ComparedPair[];
	won: number;
	lost: number;
	tied: number;
	/** The mean of `a`'s grade less `b`'s, over its graded pairs; absent with none. */
	apart?: number;
	/** `a`'s share of its picks, a tie as half; absent with none. */
	share?: number;
}

/** Pairs by case, in the order the cases come. */
export function pairsByCase(pairs: readonly ComparedPair[]): CasePairs[] {
	return [...Map.groupBy(pairs, (pair) => pair.case)].map(([of, held]) => {
		// a pair judged by criterion counts each criterion's pick; one of before, its result as a whole
		const RESULT_OF = { a: "won", b: "lost", tie: "tied" } as const;
		const results = held.flatMap((pair): PairResult[] =>
			pair.criteria
				? Object.values(pair.criteria).map(({ pick }) => RESULT_OF[pick])
				: pair.result
					? [pair.result]
					: [],
		);
		const count = (result: PairResult) =>
			results.filter((each) => each === result).length;
		const [won, lost, tied] = [count("won"), count("lost"), count("tied")];
		const graded = held.flatMap(({ a, b }) =>
			a.grade === undefined || b.grade === undefined ? [] : [a.grade - b.grade],
		);
		const picks = won + lost + tied;
		return {
			case: of,
			pairs: [...held].sort((one, other) => one.nth - other.nth),
			won,
			lost,
			tied,
			...(graded.length
				? { apart: graded.reduce((sum, each) => sum + each, 0) / graded.length }
				: {}),
			...(picks ? { share: (won + tied / 2) / picks } : {}),
		};
	});
}

/** The case that went worse first: the smaller share, then the lower grade; one with no pick yet last. */
export const worseFirst = (one: CasePairs, other: CasePairs): number =>
	(one.share ?? 2) - (other.share ?? 2) ||
	(one.apart ?? 0) - (other.apart ?? 0);

/** How a case ended for `a`, by its share. */
export const caseResultOf = ({ share }: CasePairs): PairResult | undefined =>
	share === undefined
		? undefined
		: share > 0.5
			? "won"
			: share < 0.5
				? "lost"
				: "tied";

/** `20 of 21 cases` when not every shared case gave a pick; a `--fresh` one always, `8 of 9 fresh cases`, `9 fresh cases`. */
export function casesOutOf({
	numbers,
	casesShared,
	casesFresh,
}: Pick<Comparison, "numbers" | "casesShared" | "casesFresh">):
	| string
	| undefined {
	if (!numbers) return undefined;
	const { cases } = numbers;
	if (casesFresh !== undefined)
		return `${cases < casesFresh ? `${cases} of ${casesFresh}` : cases} fresh cases`;
	return cases < casesShared ? `${cases} of ${casesShared} cases` : undefined;
}

/** Out of how many. */
export interface Count {
	count: number;
	of: number;
}

/** A verdict, or where a look leans: what stands beside a basis. */
export type Finding =
	| "better"
	| "worse"
	| "not certain"
	| "leans better"
	| "leans worse"
	| "leans neither way";

/** A dozen cases move by as much from one answer to the next. */
const LEANS_FROM = 0.6;

/** Which way a look of this share leans; a hair of rounding under the limit is the limit. */
const leanOf = (share: number): Finding =>
	Math.abs(share - 0.5) < LEANS_FROM - 0.5 - 1e-9
		? "leans neither way"
		: share > 0.5
			? "leans better"
			: "leans worse";

/** A share as a whole percent. One that would round onto a limit it does not reach is moved one off it: 50.4 is 51, 59.5 is 59, 99.7 is 99. */
export function sharePercent(share: number): string {
	const percent = share * 100;
	const near = Math.round(percent);
	const off = percent - near;
	const isShort =
		[0, 50, 100].includes(near) || leanOf(near / 100) !== leanOf(share);
	return String(isShort && Math.abs(off) > 1e-6 ? near + Math.sign(off) : near);
}

/** A version in a sentence, by its key. */
export const versionWords = (key: VersionKey): string =>
	key === "original"
		? "the original"
		: key.startsWith("why:")
			? `"${key.slice("why:".length)}"`
			: key;

/** What the picks of a finished comparison come to. */
export interface ComparisonNumbers {
	/** Per criterion, in the rubric's order, scripts last (criterion-verdicts#D1). */
	evidence: CriterionEvidence[];
	/** The evidence in one line, the version's targets first: the CLI and the page show it as it is. */
	evidenceLine: string;
	/** Why the evidence is to be read with care: sends failed, samples left out, too many pairs without a pick. */
	caveat?: "pairs without a pick" | "failed sends" | "samples left out";
	cases: number;
	/** Pairs a case, where every case has as many and none lacks a pick. */
	answersEach?: number;
	/** `noPick`: pairs no judge read, left out of every number. */
	pairs: { noPick: number };
	/** Pairs whose two replies are the same: a tie, and no difference in the grades. */
	equal?: number;
	/** A self-check's cases whose replies are all identical: left out of its `share`, which is over the others. */
	identicalCases?: number;
	criteria: CriterionStep[];
	/** What the bench's scripts found on the pairs; absent when the rubric runs none. */
	checks?: CheckStep[];
	/** Each guardrail of the rubric, version `a` held to it. */
	guardrails?: GuardrailWord[];
	/** Mean length of the replies, in words. */
	words: Record<Side, number>;
	/** Pairs the judge wrote two different picks for: the first counts. */
	pickedTwice?: number;
	/** How often the longer reply won, of the picks that chose between two lengths. */
	longer?: Count;
	/** The share where both are about as long; only when the longer one wins over 60 %. */
	alike?: { share: number; pairs: number };
	/** How often the reply shown second won. */
	second?: Count;
	/** Consistency: how often a pair shown both ways round got the same pick; a self-check's, and an import's where a pair stands in both. */
	consistency?: Count;
}

/** What the human agreed that a good reply is. */
export interface Rubric {
	/** Its place in `rubrics`, from 1: what a comparison names. */
	n: number;
	criteria: Criterion[];
	/** What is checked pass or fail: by the bench's scripts, or by the agent. */
	checks?: Pick<
		RubricWhole["checks"][number],
		"name" | "passesWhen" | "script" | "guardrail" | "threshold"
	>[];
	/** The project's own instructions to the judge, `coach@3f2a`. */
	judge?: string;
	/** In words, as the CLI prints them: `coach@3f2a, 1,240 characters, changed, 14 lines`. The text whole is in the mandate. */
	judgeWords?: string;
	at: string;
	/** Their words: they asked for it, or said yes. */
	humanWords?: string;
	/** The agent's reason, when it proposed it. */
	why?: string;
	/** Against the one before it; absent on the first. */
	changes?: RubricChanges;
}

/** By the names of its criteria and of what scripts check. */
export interface RubricChanges {
	added: string[];
	dropped: string[];
	reworded: string[];
	/** Who grades it or whether it guardrails, changed, in words: `guardrail on clear`, `short now script words -3`. */
	regraded?: string[];
}

/** A rubric whole, as a draft shows it: judged criteria, a script's checks, the judge's brief text. */
export interface RubricWhole {
	criteria: Criterion[];
	checks: {
		name: string;
		passesWhen: string;
		guardrail?: true;
		threshold?: Threshold;
		/** The script the bench runs, `words 45-65`; absent, the agent runs it and files its grades. */
		script?: string;
		/** On the baseline, as the self-check under this rubric ran it. */
		baseline?: Count;
		/** The last `--checks-only`: each version's count, named, and a guardrail's state. */
		dryRun?: {
			a: { name: string } & Count;
			b: { name: string } & Count;
			guardrail?: "held" | "breached" | "not checked";
		};
	}[];
	judge?: { name: string; text: string };
}

/** A step of starting an experiment, in order; `parts` are the five the person agrees to. */
export type SetupStep =
	| "question"
	| "cases"
	| "rubric"
	| "budget"
	| "your yes"
	| "baseline drawn"
	| "self-check"
	| "running";

/** An experiment's start, its parts' current state only (`gbench show '@draft'`, the start page). */
/** A case on the start page: a recorded request, by its lab's identifier, with a hint of its input. */
export interface CaseRow {
	/** The lab's name: the case's identifier, shown as it is, and its link. */
	name: string;
	/** A test case: never tuned on, used once at the end. */
	isTest: boolean;
	/** Words across its user messages. */
	words: number;
	/** Its language, only when plain to see. */
	language?: string;
	/** When it was recorded, ISO. */
	recorded: string;
	/** What sets it apart from the other cases: its last user message's own lines, cut short. */
	preview: string;
	/** recorded-cases: where it comes from, in words ("recorded run r4, call 2" or "not from the graph: …"). */
	origin: string;
	/** The recorded call's address, for a tooltip; absent when not from the graph. */
	originAddress?: string;
	/** False for a case not traced to a recorded call: an experiment drafted before the rule. */
	fromGraph: boolean;
}

export interface ExperimentSetup {
	steps: { step: SetupStep; state: "done" | "current" | "missing" }[];
	/**
	 * A draft's four steps, in order: closed (the person's ok, in their words), current (the one open: set or not yet), later
	 * (dimmed, viewable). Absent once the yes is given.
	 */
	wizard?: {
		step: WizardStep;
		state: "closed" | "current" | "later";
		/** Its content is there to show, whatever its ok. */
		set: boolean;
		ok?: string;
	}[];
	/** The parts still missing before the person's yes, in words. */
	missing: string[];
	/** The baseline, by definition the cases' current requests: drawn after the yes, never a part to agree. */
	baseline?: { name: string };
	cases?: {
		count: number;
		testCount: number;
		source?: string;
		of?: string;
		testOf?: string;
		why?: string;
		/** Fewer cases than a verdict is asked to stand on: said, never refused. */
		fewer?: string;
		/** Each case as a row the person reads: tuning ones first, then the test ones. */
		list?: CaseRow[];
	};
	rubric?: RubricWhole & { why?: string };
	budget?: { dollars: number; estimate?: number; why?: string };
	involve?: { words: string; why?: string };
	/** What every compare reads, given once: the reader's name, the sources folder's path. */
	given?: { replies?: string; sources?: string };
	/** The step the agent worked on last. */
	touched?: SetupStep;
	/** The self-check under the rubric in force: `compare:<n>` and whether it held. */
	selfCheck?: { n: number; passed: boolean };
}

/** Someone else's judgment of a version, never its author's: what a decision can rest on. */
export type VersionJudgment =
	/** `found`: what it said of this version, beside `against`. */
	| {
			on: "comparison";
			n: number;
			look?: true;
			against: VersionKey;
			found: Finding;
			/** `Rubric.n`, when another holds now: go on and drop may rest on it, a keep only by the human's word. */
			rubric?: number;
			/** Judged outside the bench: go on and drop may rest on it, never a keep. */
			imported?: true;
	  }
	/** Its count on the version, as it stood: a script's count may speak against it. */
	| ({ on: "script"; check: string } & Count)
	| { on: "peer"; by: string }
	/** Their word. */
	| { on: "human" }
	/** It never answered: its failed sends are the evidence, for a drop alone. */
	| { on: "no answer" };

/** What a finding and a decision are called wherever they are printed (the human, 2026-12-15); records and `--json` keep theirs. */
export const DECISION_WORDS: Record<"go on" | "keep" | "drop", string> = {
	"go on": "continue",
	keep: "keep",
	drop: "drop",
};

/** `recorded.judged` where nobody but the author is known to have judged: the page counts versions by it. */
export const NO_OTHER_JUDGE = "no other judge on record";
/** As it is printed. */
export const recordedWords = (judged: string): string =>
	judged === NO_OTHER_JUDGE ? "no independent judge" : judged;

/** What a decision rests on; `recorded`: filed before that was asked, with what is known of who marked the version. */
export type DecisionBasis =
	| VersionJudgment
	| { on: "recorded"; judged: string };

/**
 * Whether new answers bear a keep out: the version and what it is measured from (`against`, the original where it was sent)
 * compared on answers no keep rests on. `waiting`: not yet, and the next keep waits for it. `worse`: the human keeps it or
 * goes back, and no other is kept before; `overruled`: they kept it knowing. `unchecked`: the rubric has nothing a judge reads.
 */
export interface KeepConfirmation {
	state:
		| "waiting"
		| "confirmed"
		| "not settled"
		| "worse"
		| "overruled"
		| "unchecked"
		/** Its targets held up on fresh samples, but a guardrail was never read there: not confirmed (v1-F27). */
		| "guardrail not checked";
	against: VersionKey;
	/** Every comparison that could tell, oldest first. */
	by: { n: number; found: Finding }[];
	/** While it waits, about what the new answers cost; absent when they are there. */
	dollars?: number;
	/** While it waits, the comparison on new answers that is with its judges. */
	open?: number;
	/** While it waits, the newest comparison that would tell, had the rubric it was judged by not changed to `now`. */
	older?: { n: number; found: Finding; rubric: number; now: number };
	/** The fresh comparison's evidence, per criterion, as `confirm` recorded it. */
	evidence?: CriterionEvidence[];
	/** The criteria the version targets: what `confirmed` held up on. */
	targets?: string[];
	/** `guardrail not checked`: the guardrails the fresh comparison could not read, what is missing to confirm. */
	unchecked?: string[];
}

const ORDINALS = ["", "", "second", "third", "fourth", "fifth"];
/** A finding on fresh samples, as a keep's state. */
const CONFIRMED_WORDS: Partial<Record<Finding, string>> = {
	better: "confirmed",
	worse: "failed confirmation",
};

/** A keep in a sentence, the same on the page, in the CLI and at the end; `label` is the version as it is said. */
export function keepWords(
	label: string,
	{
		state,
		against,
		by,
		dollars,
		open,
		older,
		unchecked = [],
	}: KeepConfirmation,
): string {
	const start = versionWords(against);
	// the comparison that tells first, then the others: each one's evidence is its own line (criterion-verdicts#D1)
	const shown = by.findLast(
		({ found }) => state !== "worse" || found === "worse",
	);
	const on = [shown, ...by.filter((each) => each !== shown)]
		.flatMap((each) => (each ? [`compare:${each.n}`] : []))
		.join(", ");
	const head = older
		? `Unconfirmed under rubric ${older.now} · ${CONFIRMED_WORDS[older.found] ?? "not settled"} under rubric ${older.rubric} (compare:${older.n}): ${label} is kept.`
		: `Unconfirmed: ${label} is kept. Part of what it gained may be luck: of versions no better than ${start}, about 1 in 40 looks better on its targets by chance.`;
	switch (state) {
		case "waiting":
			return `${head} ${open ? `The check, compare:${open} on fresh samples, is with its judges.` : `To check: fresh samples from both${dollars ? `, about ${dollarsText(dollars)}` : ""}, judged again.`}`;
		case "confirmed":
			return by.length === 1
				? `Confirmed: ${label} is kept; on fresh samples its targets held up and the guardrails held (${on}).`
				: `Confirmed, weak: ${label} is kept; its targets held up on fresh samples, but only the ${ORDINALS[by.length] ?? `${by.length}th`} time it was asked (${on}).`;
		case "not settled":
			return `Unconfirmed: ${label} is kept; on fresh samples its targets did not clearly hold up (${on}).`;
		case "worse":
			return `Failed confirmation: ${label} is kept, worse than ${start} on a target or a guardrail on fresh samples (${on}): human needed, keep it or go back.`;
		case "overruled":
			return `Failed confirmation: ${label} is worse on a target or a guardrail on fresh samples (${on}), and the human keeps it.`;
		case "unchecked":
			return `Unconfirmed: ${label} is kept; the rubric has no criterion for a judge, so nothing can confirm it.`;
		case "guardrail not checked":
			return `Unconfirmed: ${label} is kept; on fresh samples its targets held up, but ${unchecked.length === 1 ? "the guardrail" : "the guardrails"} ${unchecked.join(", ")} ${unchecked.length === 1 ? "was" : "were"} not read on any case (${on}): a comparison that reads ${unchecked.length === 1 ? "it" : "them"} confirms it.`;
	}
}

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
	/** On a keep that rests on something else: what the version's newest full comparison with the start found. */
	start?: { n: number; against: VersionKey; found: Finding };
	/** On a version's keep, one that waits for the human too, while nothing took it back. */
	confirmation?: KeepConfirmation;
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
	/** The criteria it was made to improve, from `--targets`: they lead its evidence line, never guessed. */
	targets?: string[];
	/** When its first request was sent. */
	at: string;
	cases: number;
	/** Answered tries, and how many of them a judge has read. */
	answers: number;
	answersJudged: number;
	/** Dollars its answers cost; null while one has no price. */
	cost: number | null;
	/** Tries a script passed, per check. */
	checks: ({ name: string; by: string } & Count)[];
	opinions: VersionOpinion[];
	/** The strongest judgment it has from another than its author: a comparison, a script, a look, a peer; `recorded` for one marked or decided before that was asked. Absent: not judged yet. */
	judged?: DecisionBasis;
	/** A comparison's number: its newest finished one as `a`, a whole one before a look; a `same` and a `fromStart` left out. */
	comparison?: number;
}

/** One comparison, finished or not. Its address is `compare:<n>`, a pair's `compare:<n>/<pair>`. */
export interface Comparison {
	/** While its judges are out: `14 of 25 judges in: 9 picking, 16 single`, then each failed file. */
	judgesIn?: string[];
	n: number;
	at: string;
	a: VersionKey;
	b: VersionKey;
	/** `look`: one pair a case, one judge, no verdict. `selfCheck`: a version against itself, which checks the judge; `same` in records of before. */
	kind: "full" | "look" | "selfCheck" | "imported";
	/**
	 * A finished self-check: `passed`, `failed`, or `unmeasured` (a part could not be measured: never a failure), and why in
	 * one line.
	 */
	verdict?: { state: "passed" | "failed" | "unmeasured"; why?: string };
	/** A self-check's single graders, each reply graded again by fresh judges: how alike the two gradings are. */
	retest?: {
		criterion: string;
		of: number;
		exact: number;
		withinOne: number;
		widest: number;
	}[];
	/** `imported`: judged outside the bench, by whom, and whether blind. */
	imported?: { judge: string; blind: boolean };
	/** Not the first of these two: on answers none had read. */
	fresh?: true;
	/** One side's answers are those it was kept on, in comparison `n`: its luck is in the numbers. */
	choseBy?: { side: Side; n: number };
	/** Finished comparisons of the same two before this one, looks and other rules for the replies included. */
	earlier?: { n: number; found: Finding }[];
	/** Cases the two share; `numbers.cases` may be fewer. */
	casesShared: number;
	/** A `--fresh` one: the shared cases with answers no earlier comparison of the two had read, which it is on. */
	casesFresh?: number;
	/** The cases it is on that no pick came from, and why; absent when there are none, or they cannot be named. */
	unpaired?: { case: string; why: string }[];
	/** A version that was the reference, against the original: how far it is from the start. */
	fromStart?: true;
	/** `Rubric.n`. */
	rubric: number;
	/** The comparison whose answers these are, judged once more by a later rubric: no new answers, and no grade set against its. */
	again?: number;
	/** Those that judged all their pairs, of those asked. */
	judges: Count;
	/**
	 * Unfinished with no judge at work: its experiment ended, or every judge file is gone (v1-F26). Served as stopped,
	 * `stopped: 0 of 6 judges answered`, never as judging.
	 */
	stopped?: "experiment ended" | "judge files gone";
	/** When the bench last read a judge's picks; absent before the first, and once it is finished. */
	lastPickAt?: string;
	/** The rule of `--replies`, `turn-as-shown@91bc`; absent when the replies are as the API gave them. */
	replies?: string;
	/** Sends that failed and were left out. */
	failed: Record<Side, number>;
	/** Samples whose pair `--replies` left out, and why: the agent's choice, so it is said beside every verdict. `tooMany`: over 1 in 10 of a side, no verdict. */
	leftOut?: Record<Side, number> & { why: string[]; tooMany?: true };
	/** Messages that differ between the versions and were kept from the judges, over the cases. */
	messagesLeftOut: number;
	/** With `--sources`: the cases a source was given for, of the cases. */
	sourced?: { count: number; of: number };
	/** Absent while judges are out. */
	numbers?: ComparisonNumbers;
	/** The newest self-check of the same rubric, a version against itself: its judge's consistency, and its win rate (near 50 is good). */
	selfCheck?: { n: number; share?: number } & Count;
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
	/** Oldest first, the one in force last; none when good is one sentence. Grades are never set across two. */
	rubrics: Rubric[];
	/** One that waits for the human's yes; nothing stops for it. */
	rubricProposed?: Omit<Rubric, "n">;
	/** The person's calibration of the rubric in force; absent without a judged rubric. */
	calibration?: CalibrationSummary;
}

/** Where the person's calibration stands, in a word, and each judged criterion's trust (criterion-verdicts#D4). */
export interface CalibrationSummary {
	state: CalibrationView["state"];
	due?: string;
	/** While labelling. */
	labelled?: Count;
	trust: Record<string, Trust>;
	/** By calibrated criterion, the figures its trust rests on: what the trust's tooltip says (v1-F28). */
	agreement?: Record<string, TrustFigures>;
	/** By criterion, how its judges graded the golden samples, under its definition in force (golden-set). */
	golden?: Record<string, GoldenFigures>;
}

// ── golden set: samples with known grades, graded blind like real ones ──

/** A sample of the project's golden set: a reply whose grade on some criteria the person agreed to. */
export interface GoldenSample {
	id: string;
	/** What the person reads in the chat list: "Three-way split". */
	title?: string;
	/** The reply as the judges read it; or `reply`, a raw answer the experiment's reader reads. */
	text?: string;
	reply?: string;
	/** The lab whose messages it answers, as a real case's; else `heading`, one message. */
	case?: string;
	heading?: string;
	/** Its facts; else the experiment's sources folder's `<case>.txt`. */
	sources?: string;
	/** By criterion, its grade. */
	expect: Record<string, number>;
	why?: string;
	/** A note: what it was made from. */
	derivedFrom?: string;
}

/** The project's golden set, and the person's ok on it as it is. */
export interface GoldenSet {
	samples: GoldenSample[];
	why?: string;
	at: string;
	/** The person's words, on the set as fingerprinted: a change asks for them again. */
	ok?: { words: string; at: string; fingerprint: string };
	fingerprint: string;
}

/** How a criterion's judges graded its golden samples: each judge's grade counts once. */
export interface GoldenFigures {
	/** Grades given; the same as expected; one off at most. */
	n: number;
	matched: number;
	withinOne: number;
	samples: number;
	/** Samples whose judges were 2 or more apart. */
	split: number;
	/** Judges still out. */
	waiting?: number;
}

/** A golden sample a judge graded otherwise than expected, or its judges split on. */
export interface GoldenMiss {
	sample: string;
	title?: string;
	text: string;
	expected: number;
	grades: number[];
	whys: string[];
}

/** `GET /api/golden/:criterion`: its figures and misses under the experiment's rubric in force. */
export interface GoldenCriterionView {
	criterion: string;
	figures: GoldenFigures;
	misses: GoldenMiss[];
}

/** What a criterion's trust rests on: κ, its range, the pairs it was read on, or why κ tells nothing. */
export type TrustFigures = Pick<
	CriterionAgreement,
	"n" | "kappa" | "kappaCi" | "kappaNa" | "fromRubric"
>;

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
	/** What a criterion's dedicated judge flagged in it: the words, and why. */
	flags?: ReplyFlag[];
	/** The rubric's scripts on it, in the rubric's order: passed, failed, or `null` where it could not run. */
	checks?: ReplyCheck[];
}

/** One script's answer on one reply. */
export interface ReplyCheck {
	name: string;
	pass: boolean | null;
	why?: string;
	guardrail?: true;
}

/** A passage an dedicated judge flagged in a reply. */
export interface ReplyFlag {
	criterion: string;
	text: string;
	why: string;
}

/** One pair of a finished comparison. */
export interface ComparedPair {
	n: number;
	case: string;
	/** Which of the case's pairs, and of how many. */
	nth: number;
	of: number;
	/** For `a`; absent while its judges are out, and so are `why` and the grades. */
	result?: PairResult;
	/** Which side the judge was shown first. */
	first: Side;
	/** By criterion, the pairwise judge's pick for a side and its reason; absent while its judges are out. */
	criteria?: Record<string, { pick: CriterionPick; why?: string }>;
	a: ComparedReply;
	b: ComparedReply;
}

/** What both replies of a case answer: the messages both requests hold, and `--sources`' text. */
export interface CaseFacts {
	messages: { role: string; text: string }[];
	source?: string;
}

/** A reply as the person sees it in a calibration: nothing in it names a side, a version, a length or a time. */
export interface BlindReply {
	text: string;
	translation?: string;
}

/** `GET /api/comparisons/:n`; `pairs` and `facts` are empty while judges are out, for a pair names its sides. */
export interface ComparisonDetail extends Comparison {
	/** `exp:<n>`. */
	experiment: string;
	names: Record<Side, string>;
	pairs: ComparedPair[];
	/** By case. */
	facts: Record<string, CaseFacts>;
	/** What each side's samples were sent with, and what an answer cost. */
	sent: Record<Side, SideSent>;
}

/** A side's request settings over its samples: each the distinct values, more than one when its samples mix them. */
export interface SideSent {
	model: string[];
	/** `output_config.effort`, else the thinking setting; `default` when the request sets none. */
	effort: string[];
	maxTokens: string[];
	temperature: string[];
	/** `none`, or `json schema <hash>`: two hashes, two schemas. */
	schema: string[];
	/** Samples whose request is not on record. */
	unrecorded: number;
	/** Per answer, over the samples with a price and usage. */
	cost?: number;
	outputTokens?: number;
}

const SENT_SETTINGS = [
	["model", "model", true],
	["effort", "effort", true],
	["maxTokens", "max tokens", false],
	["temperature", "temperature", false],
	["schema", "output schema", false],
] as const;

const settingWords = (values: string[]): string =>
	values.length === 0
		? "not recorded"
		: values.length > 1
			? `mixed: ${values.join(", ")}`
			: (values[0] as string);

export interface SentRow {
	label: string;
	words: string;
	differs?: true;
}

/**
 * The comparison's request settings and its judges, page and CLI alike: model and effort always, the rest only when the
 * two sides differ; what an answer cost, for length moves grades. `names` are the versions' as the pane says them.
 */
export function sentRows(
	detail: Pick<ComparisonDetail, "sent" | "kind" | "imported">,
	names: Record<Side, string>,
): SentRow[] {
	const { a, b } = detail.sent;
	const settings = SENT_SETTINGS.flatMap(([key, label, always]): SentRow[] => {
		const [mine, theirs] = [settingWords(a[key]), settingWords(b[key])];
		if (mine === theirs) return always ? [{ label, words: mine }] : [];
		return [
			{
				label,
				words: `${names.a} ${mine} · ${names.b} ${theirs}`,
				differs: true as const,
			},
		];
	});
	const perAnswer = (side: SideSent) =>
		[
			side.cost !== undefined ? dollarsText(side.cost) : undefined,
			side.outputTokens !== undefined
				? `${Math.round(side.outputTokens).toLocaleString("en-US")} output tokens`
				: undefined,
		]
			.filter(Boolean)
			.join(", ") || "not recorded";
	const unrecorded = a.unrecorded + b.unrecorded;
	return [
		...settings,
		...(unrecorded
			? [
					{
						label: "requests",
						words: `${unrecorded} samples sent before requests were kept`,
					},
				]
			: []),
		{
			label: "per answer",
			words: `${names.a} ${perAnswer(a)} · ${names.b} ${perAnswer(b)}`,
		},
		{ label: "judged by", words: judgesWords(detail) },
	];
}

/** Who judged: what the records hold, and what the skill instructs but nothing records. */
function judgesWords({
	kind,
	imported,
}: Pick<ComparisonDetail, "kind" | "imported">): string {
	if (imported)
		return `imported, ${imported.judge}, ${imported.blind ? "blind" : "not blind"}`;
	const who = "subagents, blind; model not recorded";
	return kind === "look"
		? `${who}; a pilot: a kept judge allowed`
		: `${who}; fresh each file as instructed, not recorded`;
}

/** A pair's criteria where its two grades differ, as `specific 8 vs 6`; none differing, `same on every criterion`; ungraded, undefined. Page and CLI say it alike. */
export function criteriaDiffering(pair: {
	a: { grades?: Record<string, number> };
	b: { grades?: Record<string, number> };
}):
	| { words: string; differ: { name: string; a: number; b: number }[] }
	| undefined {
	const { a, b } = { a: pair.a.grades, b: pair.b.grades };
	if (!a || !b) return undefined;
	const differ = Object.entries(a).flatMap(([name, grade]) =>
		b[name] !== undefined && b[name] !== grade
			? [{ name, a: grade, b: b[name] }]
			: [],
	);
	return {
		differ,
		words: differ.length
			? differ.map((each) => `${each.name} ${each.a} vs ${each.b}`).join(", ")
			: "same on every criterion",
	};
}

/** A script's pass rate on both sides, as the verdict says it: `career-years 27/30 vs 21/30`. */
/** One script's pass counts, each side named, no direction: `length v7 26/30 · original 14/30`. */
export const checkWords = (
	{ name, a, b, unchecked }: CheckStep,
	names: Record<Side, string>,
): string =>
	`${name} ${names.a} ${a.count}/${a.of} · ${names.b} ${b.count}/${b.of}${unchecked ? `, ${unchecked} not checked` : ""}`;

/**
 * The guardrails in one line, each with its state for the version (`a`): `guardrails: no BS: held · short: breached`.
 * Held when `a` is not clearly worse on it, the other side being worse included; breached when `a` is (v2-F12).
 */
export function guardrailsWords(
	guardrails: readonly GuardrailWord[] | undefined,
): string | undefined {
	if (!guardrails?.length) return undefined;
	return `guardrails: ${guardrails
		.map(
			({ name, state, worse }) => `${name}: ${guardrailStateOf(state, worse)}`,
		)
		.join(" · ")}`;
}

/** A guardrail's state for the version `a`, from how the evidence read it. */
export const guardrailStateOf = (
	state: GuardrailWord["state"],
	worse: Side | undefined,
): GuardrailState =>
	state === "not checked"
		? "not checked"
		: state === "worse" && worse === "a"
			? "breached"
			: "held";

// ── calibration: the person's own labels, per criterion, against the graders (criterion-verdicts#D4–D9) ──

/** The person's label on one criterion of a pair, as the page shows it: the reply shown first is A. */
export type CalibrationLabel = "A" | "B" | "tie";
/** How a pair came into a draw: by lot, or because the judges split on it. */
export type CalibrationHalf = "random" | "split";
/** Pairs a calibration asks, half by lot and half where the judges split (criterion-verdicts#D4). */
export const CALIBRATION_PAIRS = 30;
/** Fresh pairs a rubric fix is verified on, never one asked before (criterion-verdicts#D5). */
export const VERIFY_PAIRS = 20;
/** Cohen's κ from which a criterion's grader is trusted (criterion-verdicts#D4). */
export const CALIBRATION_TRUSTED_FROM = 0.6;

/** What the graders were told when a set was drawn: a change to any of it asks for a calibration again (criterion-verdicts#D8). */
export interface CalibrationBasis {
	rubric: number;
	/** By criterion, a fingerprint of its question, anchors and brief. */
	criteria: Record<string, string>;
	/** The judge brief's name, `coach@3f2a`. */
	judgeBrief?: string;
	/** The judges' model, as the agent named it. */
	judgeModel?: string;
}

/** One pair of a draw: a comparison's pair, the side shown as A, and the person's labels by criterion. */
export interface CalibrationSetPair {
	id: string;
	comparison: number;
	n: number;
	first: Side;
	half: CalibrationHalf;
	labels: Record<string, CalibrationLabel>;
}

/** A draw the person labels: a calibration of every judged criterion, or a fix verified on one. */
export interface CalibrationSet {
	n: number;
	experiment: number;
	kind: "calibrate" | "verify";
	criteria: string[];
	basis: CalibrationBasis;
	pairs: CalibrationSetPair[];
	at: string;
	/** When the person confirmed their labels: none can change after. */
	confirmed?: string;
	/** Each label the person changed after giving it, oldest first. */
	changes?: CalibrationChange[];
}

/** A label changed after it was given: by whom, when, from what to what. */
export interface CalibrationChange {
	pair: string;
	criterion: string;
	from: CalibrationLabel;
	to: CalibrationLabel;
	by: "person";
	at: string;
}

/** Agreement on part of a criterion's pairs. */
export interface HalfAgreement {
	n: number;
	agreement: number;
	kappa: number;
}

/** How far a criterion's grader agrees with the person (criterion-verdicts#D4); never shown to a judge. */
export interface CriterionAgreement {
	criterion: string;
	/** The rubric its labels were given under, when older than the one in force: its definition has not changed since. */
	fromRubric?: number;
	/** Pairs both labelled. */
	n: number;
	/** Share of them with the same label. */
	agreement: number;
	/** The same, on the pairs neither called a tie; undefined with none. */
	agreementNoTies?: number;
	/** Cohen's κ on A / tie / B, and its 95 % range by bootstrap. */
	kappa: number;
	kappaCi: [low: number, high: number];
	/** Counts by the person's label, then the grader's. */
	confusion: Record<CalibrationLabel, Record<CalibrationLabel, number>>;
	/** The same on the pairs drawn by lot and on those where the judges split. */
	half: Record<CalibrationHalf, HalfAgreement>;
	trust: Trust;
	/** Why κ tells nothing here: one side gave a single label every time; κ and its range are then 0. */
	kappaNa?: string;
}

/** A criterion as the person labels it. */
export interface CalibrationCriterion {
	name: string;
	asks: string;
	scale?: string[];
	guardrail?: true;
	/** Who grades it: the pairwise judge, or a single grader of its own, each reply alone. */
	grader: Exclude<Grader, "script">;
}

/** A check of the rubric a script grades: it needs no calibration, listed with "—". */
export interface CalibrationCheck {
	name: string;
	guardrail?: true;
}

/** A pair to label: its facts, both replies blind, the labels so far. */
export interface CalibrationLabelPair {
	id: string;
	/** The case it answers, its lab's name. */
	case: string;
	facts: CaseFacts;
	replies: [BlindReply, BlindReply];
	labels: Record<string, CalibrationLabel>;
}

/** A pair the person and the grader labelled otherwise, on a criterion not trusted. */
export interface CalibrationDisagreement {
	id: string;
	/** The case it answers, its lab's name. */
	case: string;
	/** The grader's reason on this criterion, as it wrote it. */
	why?: string;
	replies: [BlindReply, BlindReply];
	person: CalibrationLabel;
	grader: CalibrationLabel;
}

/** `GET /api/experiments/:id/calibration`: the person's calibration of the rubric in force. */
export interface CalibrationView {
	experiment: number;
	rubric: number;
	state: "not calibrated" | "labelling" | "done" | "skipped";
	/** The rubric's judged criteria; a programmatic grader needs no calibration. */
	criteria: CalibrationCriterion[];
	/** The rubric's checks a script grades. */
	checks: CalibrationCheck[];
	/** Why it is to be done again: the rubric, the judge model or the brief changed. */
	due?: string;
	/** The draw being labelled, or the newest one labelled. */
	set?: {
		n: number;
		kind: CalibrationSet["kind"];
		at: string;
		criteria: CalibrationCriterion[];
		labelled: Count;
		/** While the person may still change a label: until they confirm, under the rubric's words then in force. */
		pairs: CalibrationLabelPair[];
		/** When the person confirmed their labels. */
		confirmed?: string;
		/** How many labels they changed after giving them. */
		changes: number;
	};
	/** Once labelled: every criterion calibrated, the newest verification of each standing. */
	agreement?: CriterionAgreement[];
	/** Per criterion with any: the pairs the person and its grader labelled otherwise. */
	disagreements?: { criterion: string; pairs: CalibrationDisagreement[] }[];
	/** By criterion graded on the approved golden set under its definition in force: figures and misses (golden-set). */
	golden?: GoldenCriterionView[];
	skipped?: { words: string; at: string };
}

/** `POST /api/experiments/:id/calibration`: one label, kept at once; 409 with `{refused}` when it cannot be. `was`: the label the page showed. */
export interface CalibrationLabelAct {
	act: "label";
	id: string;
	criterion: string;
	pick: CalibrationLabel;
	was?: CalibrationLabel;
}

/** `POST /api/experiments/:id/calibration`: the person confirms every label of the draw; none changes after. */
export interface CalibrationConfirmAct {
	act: "confirm";
	/** The draw's number, as the page showed it. */
	n: number;
}
