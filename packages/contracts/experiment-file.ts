// An experiment's file as the bench reads it (the evaluations design): every line, and who decided it.
import type { RubricCriterion } from "./rubric";

/** Who decided a line: where it stands in the file says it. */
export type DecidedBy = "person" | "agent";

/** `<graph>/<step>`. */
export interface StepName {
	graph: string;
	step: string;
}

export interface ExperimentFile {
	/** What the person wants to see. */
	see: string;
	/** The step whose output they finally see, later in the same graph; none: the step worked on. */
	final?: StepName;
	/** The step to improve. */
	workOn: StepName;
	cases: { recordings: number[] } | { threads: string[] };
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
	/** The steps that write and send nothing for real. */
	safeToReplay: string[];
	/** The cases where it is unclear what is right: results are given with and without them. */
	disputed: string[];
	/** Who decided each line, and each question by its name. */
	by: Record<string, DecidedBy>;
}
