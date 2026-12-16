// What the Experiments screen says of an experiment (experiments#D16, #D35 (4)): the page speaks to the human.
import type {
	ExperimentState,
	ExperimentSummary,
} from "@graph-bench/contracts";

/** The state the human is shown: a keep or a question that waits for them says so, also where sends go on. */
export function shownStateOf(
	experiment: Pick<ExperimentSummary, "state" | "waitsForHuman">,
): ExperimentState {
	return experiment.state === "running" && experiment.waitsForHuman
		? "waiting for the human"
		: experiment.state;
}

/** What the agent waits for; the question itself stays in the chat. */
export const humanNeededFor = ({
	waitsForHuman,
}: Pick<ExperimentSummary, "waitsForHuman">): string | undefined =>
	waitsForHuman &&
	{
		question: "your agent asked you something in the chat",
		judging: "your correction of the judges is not finished",
		decision: "a decision waits for your yes",
		yes: "your yes",
	}[waitsForHuman];

/** The head's state, as v17's `ExperimentState` says it to the human. */
export function stateWordsOf(state: ExperimentState): string {
	switch (state) {
		case "draft":
			return "draft";
		case "running":
			return "running";
		case "paused":
			return "paused by human";
		case "waiting for the human":
			return "human needed";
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
		case "draft":
			return "running";
		case "paused":
			return "paused";
		case "waiting for the human":
			return "human";
		case "budget reached":
			return "over";
		case "ended":
			return "ended";
	}
}
