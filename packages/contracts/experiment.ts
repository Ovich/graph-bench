// An experiment as the page and `gbench show --json` read it: what the person wants to see, the step worked on, its cases,
// versions and questions, what its replays cost. The file it is says the rest.
import type { Decision, VersionKeep } from "./decision";
import type { DecidedBy } from "./experiment-file";
import type { HeldRubric, Rubric } from "./rubric";

/** It runs until it is finished, or another takes its place; nothing in it ever waits for the person. */
export type ExperimentPhase = "running" | "ended";

/** Cases on one side: how many, from how many conversations (one input counts as one too), and how many a result needs. */
export interface CountedCases {
	count: number;
	threads: number;
	needed: number;
}

export interface ExperimentState {
	n: number;
	/** `exp:<n>`. */
	address: string;
	/** What the person wants to see. */
	question: string;
	why?: string;
	phase: ExperimentPhase;
	opened: string;
	ended?: string;
	/** `<graph>/<step>`: the step worked on, and the one finally seen; none before the file. */
	workOn?: string;
	final?: string;
	goodEnough?: string;
	/** Who decided each line of its file; none before the file. */
	by?: Record<string, DecidedBy>;
	/** The cases where it is unclear what is right. */
	disputed?: string[];
	/** Its cases to work on, and those held back to confirm on. */
	cases?: { tuning: CountedCases; test?: CountedCases };
	/** Its versions, in the order they joined, the original first; `missing`: the worktree is gone. */
	versions?: {
		name: string;
		commit: string;
		original: boolean;
		missing?: true;
	}[];
	/** The questions in force, and every set that held, oldest first. */
	rubric?: Rubric;
	rubrics: HeldRubric[];
	/** Dollars its own replays cost; those reused from another experiment cost it nothing. */
	spent: number;
	samples: { own: number; reused: number };
	/** Before `finish`: the decisions on its versions, oldest first; and each version's keep as they leave it. */
	decisions: Decision[];
	keeps: VersionKeep[];
}
