// What good means for an experiment's samples: the questions of an experiment's file, answered through compare/. A criterion
// reads one step of a sample, by its node's name.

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

/** The most a score moves either way. */
const SCORE_REACH = 100;

/**
 * A result in its one unit (T27, the person's pick): a change from −100 to +100, 0 none. A win rate as how much more
 * often the second version won than lost (74 % → +48); a grade or a pass rate as its difference over how far it can move.
 * Beyond the reach, as an interval on few cases can be, it is held at the end.
 */
export function scoreOf(
	grader: CriterionGrader,
	isWinRate: boolean,
	value: number,
): number {
	if (!Number.isFinite(value)) return value;
	const change = isWinRate ? 2 * value - 1 : value / valueReachOf(grader);
	return Math.max(-1, Math.min(1, change)) * SCORE_REACH;
}

/** Anchors an LLM-graded criterion holds: grade 1 to grade 5, one line each. */
export const ANCHORED_GRADES = 5;

export interface RubricCriterion {
	/** Words, letters, digits or `-`; unique in its rubric. */
	name: string;
	/** The question it asks of a sample, one line. */
	asks: string;
	grader: CriterionGrader;
	/** The sample's nodes it reads, by name. */
	nodes: string[];
	/** The project's reader its judges read those nodes through; none: their output as it is. */
	reader?: string;
	/** Its check's or its reader's bytes in one word: changed, it is another question. */
	program?: string;
	/** An LLM grader's anchors, grade 1 first, `ANCHORED_GRADES` of them; absent on a programmatic criterion. */
	scale?: string[];
	/** A programmatic criterion's check: a built-in or a file of the project, with its argument (`words 45-65`). */
	check?: string;
	/** Must not get worse: a version clearly worse on it breaches it. */
	guardrail?: true;
}

/** What a criterion's name stands for. */
export type CriterionAsked = Pick<
	RubricCriterion,
	"asks" | "grader" | "check" | "reader" | "scale"
>;

/** What a set of questions changes on one of them against the set before it, each side in one line. */
export interface RubricChange {
	name: string;
	/** Its words, its reader (the program or which), or its check's program: changed alone, each is told as itself. */
	what: "reworded" | "reader changed" | "check changed" | "added" | "dropped";
	before?: string | undefined;
	now?: string | undefined;
}

/** A set of questions an experiment was judged by, numbered from 1. */
export interface HeldRubric extends Rubric {
	n: number;
	changes: RubricChange[];
}

const CHANGE_WORDS = {
	reworded: "reworded ",
	"reader changed": "reader changed ",
	"check changed": "check changed ",
	added: "+ ",
	dropped: "− ",
};
/** `reworded kind, reader changed facts, + next step, − length`. */
export const changesTextOf = (changes: readonly RubricChange[]): string =>
	changes.map(({ name, what }) => CHANGE_WORDS[what] + name).join(", ");

/** A set of questions. */
export interface Rubric {
	criteria: RubricCriterion[];
	/** When it was set, ISO. */
	at: string;
}

/** A check as a question names it: `words 45-65` is the built-in `words` and its argument. */
export function checkParts(check: string): { name: string; arg: string } {
	const [name = "", ...rest] = check.trim().split(/\s+/);
	return { name, arg: rest.join(" ") };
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

/** The bench's own checks; any other is a file of the project. */
const OWN_CHECKS = ["words", "numbers-in-sources"];

/** The project's file that answers a criterion, by its name, and what it is given: `row-length.mjs`, `30`. */
export function programOf({
	check,
}: CriterionAsked): { file: string; limits: string } | undefined {
	if (check === undefined) return undefined;
	const { name, arg } = checkParts(check);
	return OWN_CHECKS.includes(name)
		? undefined
		: { file: name.split(/[\\/]/).at(-1) ?? name, limits: arg };
}

/** The question a criterion asks, in words; none where a file of the project answers it: its path asks nothing. */
export const questionWordsOf = ({
	asks,
	check,
}: CriterionAsked): string | undefined =>
	check === undefined
		? asks
		: OWN_CHECKS.includes(checkParts(check).name)
			? checkWordsOf(check)
			: undefined;

/** A check in words: `at most 40 words`, `10 to 45 words`; another by its name and argument. */
export function checkWordsOf(check: string): string {
	const { name, arg } = checkParts(check);
	const { min, max } = (name === "words" && wordRange(arg)) || {};
	if (min !== undefined && max !== undefined) return `${min} to ${max} words`;
	if (max !== undefined) return `at most ${max} words`;
	if (min !== undefined) return `at least ${min} words`;
	return `${name.replaceAll("-", " ")} ${arg}`.trim();
}
