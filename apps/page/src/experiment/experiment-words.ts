// What the Experiments screen says of an experiment (experiments#D16, #D35 (4)): the page speaks to the person.
import type {
	ExperimentState,
	ExperimentSummary,
} from "@graph-bench/contracts";

/** The state the person is shown: a keep or a question that waits for them says so, also where sends go on. */
export function shownStateOf(
	experiment: Pick<ExperimentSummary, "state" | "waitsForHuman">,
): ExperimentState {
	return experiment.state === "running" && experiment.waitsForHuman
		? "waiting for the human"
		: experiment.state;
}

/** The head's state, as v17's `ExperimentState` says it to the person. */
export function stateWordsOf(state: ExperimentState): string {
	switch (state) {
		case "proposed":
			return "proposed, not agreed";
		case "running":
			return "running";
		case "paused":
			return "paused by you";
		case "waiting for the human":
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
		case "waiting for the human":
			return "withyou";
		case "budget reached":
			return "over";
		case "ended":
			return "ended";
	}
}
