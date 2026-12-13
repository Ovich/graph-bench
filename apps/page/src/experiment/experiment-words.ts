// What the Experiments screen says of an experiment (experiments#D16, #D35 (4)): the page speaks to the person.
import type { ExperimentState, VerdictKind } from "@graph-bench/contracts";

/** The head's state, as v17's `ExperimentState` says it to the person. */
export function stateWordsOf(state: ExperimentState): string {
	switch (state) {
		case "proposed":
			return "proposed, not agreed";
		case "running":
			return "running";
		case "paused":
			return "paused by you";
		case "with you":
			return "waiting for you";
		case "budget reached":
			return "budget reached";
		case "ended":
			return "ended";
	}
}

/** The state's colour class, v17's `.xstate.<look>`. */
export function stateLookOf(state: ExperimentState): string {
	switch (state) {
		case "running":
		case "proposed":
			return "running";
		case "paused":
			return "paused";
		case "with you":
			return "withyou";
		case "budget reached":
			return "over";
		case "ended":
			return "ended";
	}
}

/** The calls the original context's row stands for, of the experiment's: "all" only when it is every one. */
export const originalCallsWordsOf = (own: number, all: number): string =>
	own === 1 && all === 1
		? "on its recorded call"
		: own === all
			? `on all ${all} recorded calls`
			: `on ${own} of ${all} recorded calls`;

/** What the agent proposes, after "The agent proposes". */
export const PROPOSAL_WORDS: Record<VerdictKind, string> = {
	keep: "keep",
	drop: "drop",
	next: "a next round",
	ask: "",
};

/** "differs by N tokens", a case's match with its call. */
export const differsWordsOf = (byTokens: number): string =>
	`differs by ${byTokens} tokens`;
