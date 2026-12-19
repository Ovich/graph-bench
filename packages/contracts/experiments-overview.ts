// What the page reads of the experiments as a whole and of one being set up (node-replay T10): the overview's nodes, each
// with its experiments and their comparisons' verdicts; what one is made of; and each version's server as the rail shows it. Read-only, worked out on the instance from the records (AGENTS.md rule 0f).

import type {
	CaseInterval,
	CriterionStanding,
	GuardrailState,
} from "./comparison";
import type { ComparedVersion } from "./comparison-detail";
import type { Decision } from "./decision";
import type { ExperimentPhase, ExperimentState } from "./experiment";
import type { CriterionGrader, HeldRubric } from "./rubric";

/** A version's server: up and answering, being installed or started (since when), not serving, or its worktree gone (FIX5). */
export type VersionServingState = "ready" | "starting" | "stopped" | "missing";

/** `InstanceState.versions`: each version's server, the pinned original first. */
export interface VersionServing {
	name: string;
	original: boolean;
	port?: number;
	state: VersionServingState;
	/** While starting: when its serve began, ISO. */
	since?: string;
}

/** One criterion's verdict as the overview draws it: a chip and a point of its line. */
export interface OverviewVerdict {
	criterion: string;
	grader: CriterionGrader;
	standing: CriterionStanding;
	winRate?: CaseInterval;
	difference?: CaseInterval;
	guardrail?: GuardrailState;
	/** Read by rules older than today's. */
	olderRules?: true;
}

export interface OverviewComparison {
	n: number;
	at: string;
	a: string;
	b: string;
	selfCheck: boolean;
	/** The number of the rubric that judged it. */
	rubric: number;
	/** Every judge's answers are in. */
	judged: boolean;
	/** What it was drawn on, a keep's confirmation; absent: the tuning cases, as they are. */
	set?: "test" | "fresh";
	/** The last decision that rests on it. */
	decided?: Pick<Decision, "kind" | "reason" | "words">;
	/** A newer comparison of the same versions, cases and kind replaced it: its number (GP1 GUI-15). */
	supersededBy?: number;
	verdicts: OverviewVerdict[];
	/** The cases a check passed before and fails now. */
	failsNow?: string[];
}

export interface OverviewExperiment {
	n: number;
	/** `exp:<n>`. */
	address: string;
	question: string;
	phase: ExperimentPhase;
	opened: string;
	spent: number;
	/** Its questions, oldest first; none while it has those it started with. */
	rubrics?: HeldRubric[];
	/** In the order they joined; `kept`: a keep that stands. */
	versions: { name: string; original: boolean; kept?: true }[];
	/** Newest first. */
	comparisons: OverviewComparison[];
}

/** A node experimented on: the node its cases replay, and its graph. */
export interface OverviewNode {
	node: string;
	graph: string;
	/** Newest first. */
	experiments: OverviewExperiment[];
}

/** `GET /api/experiments`. */
export interface ExperimentsOverview {
	/** Nodes by graph, each graph's nodes in the order they were first experimented on. */
	nodes: OverviewNode[];
}

/** A case as an experiment's setup lists it. */
export interface SetupCase {
	name: string;
	node: string;
	/** `""` at the top level, `<parent>:<task id>` one subgraph level down. */
	namespace: string;
	sourceRun: string;
	calls: number;
	/** Worked on, or held back to confirm on. */
	set: "tuning" | "test";
}

/** A version as the setup shows it; its server's state comes from `InstanceState.versions`. */
export interface SetupVersion extends ComparedVersion {
	/** The original's samples this experiment reuses, at its commit. */
	reused?: number;
}

/** `GET /api/experiments/:n/setup`: what an experiment is made of, to look at. */
export interface SetupView {
	experiment: ExperimentState;
	/** The step its cases replay, and its graph. */
	node?: { name: string; graph: string };
	cases: SetupCase[];
	/** How many recorded runs its cases come from. */
	recordings: number;
	/** In the order they joined, the original first. */
	versions: SetupVersion[];
}
