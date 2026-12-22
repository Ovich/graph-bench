// What `gbench --stop` answers, from what the stop did (see-graph#D23). It ends on nothing to run: the bench is stopped,
// or stays up for other checkouts; never the line that starts it again (C3 #15).
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { notEndedWords } from "./busy-instance";
import type { StopOutcome } from "./index";

function stopText(outcome: StopOutcome): string {
	switch (outcome.kind) {
		case "none":
			return "no instance running";
		case "stopped":
			return "stopped";
		case "in-use":
			return `ended here; the bench stays up for ${outcome.by.map(({ folder, why }) => `${folder} (${why})`).join(", ")}`;
		case "sending":
			return `still sending for ${outcome.for.join(", ")}`;
		case "ended":
			return `stopped pid ${outcome.pid} (not answering)`;
		case "not-ended":
			return notEndedWords(outcome);
	}
}

export function stopAnswerOf(
	outcome: StopOutcome,
	address: string,
): VerbAnswer {
	const notEnded = outcome.kind === "not-ended";
	return {
		kind: "instance",
		address,
		text: stopText(outcome),
		data: {
			stopped: outcome.kind === "stopped" || outcome.kind === "ended",
			...(outcome.kind === "ended" || notEnded ? { pid: outcome.pid } : {}),
			...(outcome.kind === "in-use" ? { inUseBy: outcome.by } : {}),
		},
		truncated: false,
		next: [],
		exit: notEnded ? EXIT.failed : EXIT.done,
	};
}
