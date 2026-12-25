// An experiment's file as the bench reads it (the evaluations design): every line, and who decided it.
import type { RubricCriterion } from "./rubric";

/** Who decided a line: where it stands in the file says it. */
export type DecidedBy = "person" | "agent";

/** `<graph>/<step>`. */
export interface StepName {
	graph: string;
	step: string;
}

/** `<name>: { shows, run? }` under `cases:`: one input to the graph, on purpose. */
export interface CaseAsked {
	/** What it should show; may be left out beside a `run`. */
	shows?: string;
	/** `<graph>/<run>`, the run that fills it, for who prefers the file to `gbench case`. */
	run?: string;
}

/** `work_on: <graph> | <graph>/<step>`: no step, the whole graph. */
export interface WorkOn {
	graph: string;
	step?: string;
}

/** The experiment's cases by name, in their order: nothing else makes one. */
export type ExperimentCases = Record<string, CaseAsked>;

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
