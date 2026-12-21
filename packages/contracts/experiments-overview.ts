// What the page reads of the experiments: each with its versions, its comparisons' results and its best version so far; one
// in a line, as the index lists every project's; and what one is made of. Read-only, worked out from the records (AGENTS.md
// rule 0f).

import type {
	CaseInterval,
	CriterionStanding,
	GuardrailState,
} from "./comparison";
import type { Decision } from "./decision";
import type { ExperimentPhase, ExperimentState } from "./experiment";
import type {
	CriterionAsked,
	CriterionGrader,
	RubricCriterion,
} from "./rubric";

/** One question's result as a mark is drawn from it. */
export interface OverviewVerdict {
	/** The question's name. */
	reading: string;
	grader: CriterionGrader;
	standing: CriterionStanding;
	winRate?: CaseInterval;
	difference?: CaseInterval;
	guardrail?: GuardrailState;
}

/** Two versions compared; a version's own comparisons are those it is `b` of. */
export interface OverviewComparison {
	n: number;
	at: string;
	a: string;
	b: string;
	/** What it was drawn on, to confirm on; absent: the cases worked on. */
	set?: "test" | "fresh";
	verdicts: OverviewVerdict[];
}

/** How far a version's replays, or its judges' answers, are in while a line is under way. */
export interface VersionProgress {
	doing: "replaying" | "judging";
	done: number;
	of: number;
}

export interface OverviewVersion {
	name: string;
	original: boolean;
	commit: string;
	/** Its last commit's subject. */
	why?: string;
	/** The comparison its result is read from: with the original, on the cases worked on. */
	result?: number;
	/** It is being replayed, or was, and no judge said anything of it yet: its cases can be read. */
	unjudged?: true;
	/** What `finish` last found of it. */
	decided?: Pick<Decision, "kind" | "reason">;
	progress?: VersionProgress;
	/** Set aside: judged no more, never the best; `rubric`, the questions its results are from. */
	setAside?: { rubric?: number };
}

/** An experiment in one line, as a list of them shows it. */
export interface ExperimentLine {
	n: number;
	question: string;
	phase: ExperimentPhase;
	/** When something last came in. */
	at: string;
	/** Once ended: by `finish`, or by another experiment that took its place. */
	ended?: "finished" | "stopped";
	/** Its best version so far, and the questions it is better or worse on; none while nothing reads better. */
	best?: {
		version: string;
		results: {
			criterion: string;
			standing: "better" | "worse";
			/** What it asks; absent once it is asked no more. */
			asked?: CriterionAsked;
		}[];
	};
	/** What is under way on it now, and on which version, in the version's own words. */
	doing?: VersionProgress & { on: string };
}

/** An experiment with its versions and comparisons, every result on it. */
export interface OverviewExperiment extends ExperimentLine {
	/** The step it works on, and the one finally seen. */
	step: string;
	final?: string;
	/** Those worked on and those held back, and how many of them are held back. */
	cases: number;
	heldBack: number;
	spent: number;
	/** The questions in force. */
	questions: RubricCriterion[];
	/** In the order they joined, the original first. */
	versions: OverviewVersion[];
	/** Newest first; a version compared with itself is none of them. */
	comparisons: OverviewComparison[];
	/** Pairs offered to the person to label, still without their labels. */
	toLabel?: number;
}

/** `GET /api/experiments`: newest first. */
export interface ExperimentsOverview {
	experiments: OverviewExperiment[];
}

/** The index's `GET /api/experiments`: what each project's records say of its experiments and its budget, by its key. */
export type ProjectsExperiments = Record<
	string,
	{
		experiments: ExperimentLine[];
		budget?: { spent: number; dollars: number };
	}
>;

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

/** `GET /api/experiments/:n/setup`: what an experiment is made of, to look at. */
export interface SetupView {
	experiment: ExperimentState;
	/** The step its cases replay, and its graph. */
	node?: { name: string; graph: string };
	cases: SetupCase[];
	/** How many recorded runs its cases come from. */
	recordings: number;
}
