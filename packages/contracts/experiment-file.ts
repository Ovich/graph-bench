// An experiment's file as the bench reads it (the evaluations design): every line, and who decided it.
import type { RubricCriterion } from "./rubric";

/** Who decided a line: where it stands in the file says it. */
export type DecidedBy = "person" | "agent";

/** `<graph>/<step>`. */
export interface StepName {
	graph: string;
	step: string;
}

/** `cases: { from, tags?, balance? }`: which recorded cases are the experiment's, all of them (store-capture §3a; CLI decisions 8, 9). */
export interface CasesFromPool {
	/** An address: a graph's pool (`intake`), a recording (`recording:3`), a thread (`thread:<id>`), or a list of runs (`intake/r4`); it absorbs
	 * `{ recordings }` and `{ threads }`. */
	from: string | string[];
	/** All must match. */
	tags?: string[];
	/** A tag key whose values the order the cases are taken in goes round. */
	balance?: string;
	/** `at most`, in a file written before each try said how many: read, and nothing is made of it. */
	atMost?: number;
}

/** `work_on: <graph> | <graph>/<step>`: no step, the whole graph. */
export interface WorkOn {
	graph: string;
	step?: string;
}

/** One shape for every case, step or whole-graph: `{ from, … }` (CLI decision 9). */
export type ExperimentCases = CasesFromPool;

/** `safe to replay: all | [steps…]`: `all` for a whole-graph case, its store being private. */
export type SafeToReplay = string[] | "all";

export interface ExperimentFile {
	/** What the person wants to see. */
	see: string;
	/** The step whose output they finally see, later in the same graph; none: the step worked on. */
	final?: StepName;
	/** The step to improve, or the whole graph. */
	workOn: WorkOn;
	cases: ExperimentCases;
	better: RubricCriterion[];
	mustNotWorsen: RubricCriterion[];
	/** What is asked at the final step. */
	atFinal?: { better: RubricCriterion[]; mustNotWorsen: RubricCriterion[] };
	/** The project's reader the judges read the final step through. */
	readAtFinal?: string;
	/** How a change of the step worked on gets to the final one, where none of its words are seen there. */
	howItGetsThere?: string;
	/** The project's reader the judges read the step worked on through. */
	read?: string;
	/** The file of what a good answer holds, by case: the checks read it, no judge does. */
	references?: string;
	/** When to stop, in words: shown beside every verdict, read by no program. */
	goodEnough?: string;
	/** The branch or commit the versions are measured from; none: the checkout's when it starts. */
	original?: string;
	/** The models a replay may call. */
	mayPayFor: string[];
	/** The steps that write and send nothing for real; `all` for a whole graph whose store is private. */
	safeToReplay: SafeToReplay;
	/** The cases where it is unclear what is right: results are given with and without them. */
	disputed: string[];
	/** Who decided each line, and each question by its name. */
	by: Record<string, DecidedBy>;
}
