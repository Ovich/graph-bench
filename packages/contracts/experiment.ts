// An experiment as the page and `show '@exp' --json` read it (node-replay §3 experiment/): the wizard's steps, its
// cases, versions, rubric and mandate, what it spent, the questions waiting on the person.
import type { Decision, VersionKeep } from "./decision";
import type { HeldRubric, Rubric } from "./rubric";

/** The wizard's steps, in their fixed order: each set by the agent, closed by the person's ok; the ok on start is the yes. */
export type WizardStep = "cases" | "versions" | "rubric" | "mandate" | "start";

export const WIZARD_STEPS: readonly WizardStep[] = [
	"cases",
	"versions",
	"rubric",
	"mandate",
	"start",
];

/** How an experiment stands: a draft until the yes; then running, paused by the person, or ended. */
export type ExperimentPhase =
	| "draft"
	| "running"
	| "paused"
	| "waiting for the human"
	| "budget reached"
	| "ended";

/** The spend the person agreed to: dollars across the experiment's samples, both sides. */
export interface ExperimentMandate {
	budget: number;
	why?: string;
	/** When the person changed it while it ran, `why` in their words; none on the one the wizard's step agreed. */
	changed?: string;
}

/** A question the agent could not go on without, and the person's answer once given. */
export interface HumanAsk {
	n: number;
	question: string;
	asked: string;
	answer?: string;
	answered?: string;
}

/** Cases under one tag: how many, from how many threads (one input counts as one too), and how many a verdict needs. */
export interface TaggedCases {
	tag: string;
	count: number;
	threads: number;
	needed: number;
}

export interface ExperimentState {
	n: number;
	/** `exp:<n>`. */
	address: string;
	question: string;
	why?: string;
	phase: ExperimentPhase;
	opened: string;
	ended?: string;
	/**
	 * Every step: set or not, and when closed the person's ok (when, and their words) on what it holds now: a rubric or a budget
	 * changed since has the words it was changed with, and `since` says what joined after them ("3 cases"). `open`: the first
	 * step without an ok (none once started).
	 */
	steps: {
		step: WizardStep;
		set: boolean;
		ok?: string;
		words?: string;
		since?: string;
	}[];
	open?: WizardStep;
	/** The cases by tag: the tuning ones, and the test ones kept apart. */
	cases?: {
		tuning: TaggedCases;
		test?: TaggedCases;
		/** Threads that give cases to both: what was tuned on is no test. */
		inBoth?: number;
	};
	/** Its versions, in the order they joined, the pinned original first; `missing`: the worktree is gone, so no line offers it (NEW-22). */
	versions?: {
		name: string;
		commit: string;
		original: boolean;
		missing?: true;
	}[];
	/** While a draft: the versions an earlier decision dropped, left out unless named. */
	droppedVersions?: string[];
	/** The one in force; every one that held, oldest first; and one proposed, waiting for the person. */
	rubric?: Rubric;
	rubrics: HeldRubric[];
	proposal?: HeldRubric;
	/** Those the person turned down, oldest first: `n` the one that stayed, `words` their no and `at` when. */
	turnedDown?: HeldRubric[];
	/** The versions still in play not judged under the rubric in force yet, the original for its self-check. */
	toJudgeAgain: string[];
	mandate?: ExperimentMandate;
	/** While a draft: what one version's round of 3 samples a case may cost, in dollars; each version that joins costs as much. */
	perVersion?: number;
	/** Dollars its own samples cost; samples reused from another experiment cost it nothing. */
	spent: number;
	/** Its samples: replayed under it, and reused (the original's, from an earlier experiment at the same commit). */
	samples: { own: number; reused: number };
	asks: HumanAsk[];
	/** The decisions on its versions, oldest first; and each version's keep as they leave it (it stands once confirmed). */
	decisions: Decision[];
	keeps: VersionKeep[];
}
