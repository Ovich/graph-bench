// What the Experiments screen says of an experiment (experiments#D16, #D35 (4)): the page speaks to the person.
import type {
	ExperimentState,
	RoundDecision,
	RoundDotKind,
	VerdictKind,
} from "@graph-bench/contracts";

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

/** A round's dot word on the timeline: only a kept or dropped round says it. */
export function dotWordsOf(dot: RoundDotKind): string {
	switch (dot) {
		case "kept":
		case "dropped":
			return dot;
		case "open":
		case "baseline":
			return "";
	}
}

const DECISION_WORDS: Record<VerdictKind, string> = {
	keep: "Kept",
	drop: "Dropped",
	next: "Next",
	ask: "Asked",
};

/** The decision sentence's lead and who took it (experiments#D16, v17 `Decision`). */
export function decisionWordsOf(decision: RoundDecision): {
	lead: string;
	by: string;
} {
	return {
		lead: DECISION_WORDS[decision.kind],
		by:
			decision.by === "agent"
				? "decided by the agent"
				: "decided by the agent and you",
	};
}

/** "differs by N tokens", the head's and a call header's short form (experiments#D7, #D24); the whole verdict on hover. */
export const differsWordsOf = (byTokens: number): string =>
	`differs by ${byTokens} tokens`;
