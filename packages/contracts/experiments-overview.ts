// What the page reads of the experiments as a whole and of one being set up (node-replay T10): the overview's nodes, each
// with its experiments and their comparisons' verdicts; the start wizard's cases, versions, setup and spend estimate; and
// each version's server as the rail shows it. Read-only, worked out on the instance from the records (AGENTS.md rule 0f).

import type {
	CaseInterval,
	CriterionStanding,
	GuardrailState,
} from "./comparison";
import type { ComparedVersion } from "./comparison-detail";
import type { Decision } from "./decision";
import type {
	ExperimentPhase,
	ExperimentState,
	WizardStep,
} from "./experiment";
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
	budget?: number;
	spent: number;
	/** Its rubrics, oldest first, one proposed, and those turned down; none while it has the one it started with. */
	rubrics?: HeldRubric[];
	proposal?: HeldRubric;
	turnedDown?: HeldRubric[];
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
	/** The open draft, which the start wizard shows. */
	draft?: { n: number; question: string; open?: WizardStep };
}

/** A case as the wizard's cases step lists it. */
export interface WizardCase {
	name: string;
	node: string;
	/** `""` at the top level, `<parent>:<task id>` one subgraph level down. */
	namespace: string;
	sourceRun: string;
	calls: number;
	set: "tuning" | "test";
}

/** A version as the wizard's versions step shows it; its server's state comes from `InstanceState.versions`. */
export interface WizardVersion extends ComparedVersion {
	/** The original's samples this experiment reuses, at its commit. */
	reused?: number;
}

/** How a version is installed, served and given its files (gbench.json `versions`), or why it cannot be read. */
export type VersionsSetup =
	| { install?: string; serve: string; copy?: string[] }
	| { missing: string };

/** What a round would cost, from the cases' recorded calls: per sample, and over every case and version at `n`. */
export interface SpendEstimate {
	perSample: number;
	/** Model calls per sample, on average. */
	calls: number;
	n: number;
	samples: number;
	total: number;
	/** One version's round: what each that joins adds. */
	perVersion: number;
}

/** `GET /api/experiments/:n/wizard`. */
export interface WizardView {
	experiment: ExperimentState;
	/** The node the cases replay, and its graph; absent with no cases yet. */
	node?: { name: string; graph: string };
	cases: WizardCase[];
	/** The recorded runs the cases come from. */
	recordings: number;
	versions: WizardVersion[];
	setup: VersionsSetup;
	estimate?: SpendEstimate;
}
