// What good means for an experiment's samples (node-replay §3 compare: rubric, anchored 1-5, threshold, guardrails per
// node): agreed in the wizard's rubric step, graded by compare/. A criterion reads some of a sample's nodes, by name.

/** Who grades a criterion: an LLM reading two samples side by side, an LLM reading each sample alone, or a program. */
export type CriterionGrader = "pairwise" | "single" | "programmatic";

/** Anchors an LLM-graded criterion holds: grade 1 to grade 5, one line each. */
export const ANCHORED_GRADES = 5;

/** The sample's nodes a criterion reads or a guardrail holds on: their names, or every node the sample ran (`"*"`). */
export type NodesNamed = string[] | "*";

/** A bar read beside the verdict, never blocking: meets when `share` of the samples grade `min` or more (a check: pass). */
export interface CriterionThreshold {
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
	/** The person's words; none on a proposal. */
	words?: string | undefined;
	/** When the agent proposed it; none when the person asked for it. */
	proposed?: string;
	changes: RubricChange[];
}

const CHANGE_WORDS = { reworded: "reworded ", added: "+ ", dropped: "− " };
/** `reworded kind, + next step, − length`. */
export const changesTextOf = (changes: readonly RubricChange[]): string =>
	changes.map(({ name, what }) => CHANGE_WORDS[what] + name).join(", ");

/** Who a rubric came from: the person, or the agent with the person's yes. */
export const rubricAskedBy = ({ proposed, words }: HeldRubric): string =>
	(words ? "" : "waits for the person, proposed by the agent") ||
	(proposed ? "the agent, agreed by the person" : "the person");

/** A rubric as agreed: its criteria, the project's own brief to the judge, the person's ok. */
export interface Rubric {
	criteria: RubricCriterion[];
	/** The project's instructions to the judges, whole, and their name (`coach@3f2a`). */
	judge?: { name: string; text: string };
	/** When it was set, ISO. */
	at: string;
	/** Why the agent set it so. */
	why?: string;
}
