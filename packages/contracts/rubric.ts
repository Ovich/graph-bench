// What good means for an experiment's samples (node-replay §3 compare: rubric, anchored 1-5, threshold, guardrails per
// node): the questions of an experiment's file, answered through compare/. A criterion reads some of a sample's nodes, by name.

/**
 * Who answers a criterion: an LLM reading two samples side by side, an LLM reading each alone and grading it 1 to 5 or
 * saying yes or no, or a program.
 */
export type CriterionGrader =
	| "pairwise"
	| "single"
	| "yes or no"
	| "programmatic";

/** How far one sample's value can move: a grade from 1 to 5; a yes, a pass or a share from 0 to 1. */
export const valueReachOf = (grader: CriterionGrader): number =>
	grader === "single" ? 4 : 1;

/** Anchors an LLM-graded criterion holds: grade 1 to grade 5, one line each. */
export const ANCHORED_GRADES = 5;

/** The sample's nodes a criterion reads or a guardrail holds on: their names, or every node the sample ran (`"*"`). */
export type NodesNamed = string[] | "*";

/** A bar read beside the verdict, never blocking: meets when `share` of the samples grade `min` or more (a check: pass). */
interface CriterionThreshold {
	/** A grade 1-5; absent on a programmatic criterion, whose bar is its pass rate. */
	min?: number;
	/** 0 to 1. */
	share: number;
}

/** Where a criterion stands against its threshold. */
export type ThresholdStanding = "meets" | "below bar";

export interface RubricCriterion {
	/** Words, letters, digits or `-`; unique in its rubric. */
	name: string;
	/** The question it asks of a sample, one line. */
	asks: string;
	grader: CriterionGrader;
	/** The sample's nodes it reads. */
	nodes: NodesNamed;
	/** The project's reader its judges read those nodes through; none: their output as it is. */
	reader?: string;
	/** Its check's or its reader's bytes in one word: changed, it is another question. */
	program?: string;
	/** An LLM grader's anchors, grade 1 first, `ANCHORED_GRADES` of them; absent on a programmatic criterion. */
	scale?: string[];
	/** A single grader's brief, told beside the question. */
	brief?: string;
	/** A programmatic criterion's check: a file of the project's `checks/` or a built-in, with its argument (`words 45-65`). */
	check?: string;
	threshold?: CriterionThreshold;
	/** Must not get worse on these nodes: a version clearly worse on it there breaches it. */
	guardrail?: NodesNamed;
}

/** What a rubric changes on one criterion (or `judge brief`) against the rubric before it, each side in one line. */
export interface RubricChange {
	name: string;
	what: "reworded" | "added" | "dropped";
	before?: string | undefined;
	now?: string | undefined;
}

/** A rubric an experiment was judged by, or one proposed, numbered from 1. */
export interface HeldRubric extends Rubric {
	n: number;
	/** Before the file: the person's words that agreed it. */
	words?: string | undefined;
	changes: RubricChange[];
}

const CHANGE_WORDS = { reworded: "reworded ", added: "+ ", dropped: "− " };
/** `reworded kind, + next step, − length`. */
export const changesTextOf = (changes: readonly RubricChange[]): string =>
	changes.map(({ name, what }) => CHANGE_WORDS[what] + name).join(", ");

/** A set of questions; from before the file, with the project's own brief to the judge. */
export interface Rubric {
	criteria: RubricCriterion[];
	/** The project's instructions to the judges, whole, and their name (`coach@3f2a`). */
	judge?: { name: string; text: string };
	/** When it was set, ISO. */
	at: string;
	/** Why the agent set it so. */
	why?: string;
}

/** A check as the rubric names it: `words 45-65 --node draft` is the built-in `words`, its argument, its node. */
export function checkParts(check: string): {
	name: string;
	arg: string;
	node?: string;
} {
	const [name = "", ...rest] = check.trim().split(/\s+/);
	const at = rest.indexOf("--node");
	const node = at >= 0 ? rest[at + 1] : undefined;
	const arg = (at >= 0 ? [...rest.slice(0, at), ...rest.slice(at + 2)] : rest)
		.join(" ")
		.trim();
	return { name, arg, ...(node ? { node } : {}) };
}

/** `45-65`, `-65`, `45-`, or one number for at most it. */
export function wordRange(
	arg: string,
): { min?: number; max?: number } | undefined {
	const one = /^(\d+)$/.exec(arg);
	if (one) return { max: Number(one[1]) };
	const range = /^(\d*)\s*[-–]\s*(\d*)$/.exec(arg);
	if (!range || (!range[1] && !range[2])) return undefined;
	return {
		...(range[1] ? { min: Number(range[1]) } : {}),
		...(range[2] ? { max: Number(range[2]) } : {}),
	};
}

/** A check in words: `at most 40 words`, `10 to 45 words`; another by its name and argument. */
export function checkWordsOf(check: string): string {
	const { name, arg } = checkParts(check);
	const { min, max } = (name === "words" && wordRange(arg)) || {};
	if (min !== undefined && max !== undefined) return `${min} to ${max} words`;
	if (max !== undefined) return `at most ${max} words`;
	if (min !== undefined) return `at least ${min} words`;
	return `${name.replaceAll("-", " ")} ${arg}`.trim();
}
