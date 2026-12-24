// What `gbench --stop` answers, from what the stop did (see-graph#D23). It ends on nothing to run: the bench is stopped,
// or stays up for other checkouts; never the line that starts it again (C3 #15).
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { plural } from "../lib/plural";
import { notEndedWords } from "./busy-instance";
import type { StopOutcome } from "./index";
import { upgradeWords } from "./instance-record";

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
		case "opening":
			return `the bench is ${outcome.upgrade ? upgradeWords(outcome.upgrade) : `still starting (pid ${outcome.pid})`}; not stopped: run gbench --stop again once it is done`;
		case "ended":
			return `stopped pid ${outcome.pid} (not answering)`;
		case "not-ended":
			return notEndedWords(outcome);
	}
}

const serversText = (ended = 0): string =>
	ended
		? `${plural(ended, "version server")} a killed bench had left ${ended === 1 ? "is" : "are"} stopped`
		: "";

export function stopAnswerOf(
	outcome: StopOutcome,
	address: string,
): VerbAnswer {
	const notEnded = outcome.kind === "not-ended";
	const isOpening = outcome.kind === "opening";
	return {
		kind: "instance",
		address,
		text: [stopText(outcome), serversText(outcome.serversEnded)]
			.filter(Boolean)
			.join("; "),
		data: {
			stopped: outcome.kind === "stopped" || outcome.kind === "ended",
			...(outcome.kind === "ended" || notEnded || isOpening
				? { pid: outcome.pid }
				: {}),
			...(outcome.kind === "in-use" ? { inUseBy: outcome.by } : {}),
		},
		truncated: false,
		next: isOpening ? ["gbench --stop"] : [],
		exit: notEnded ? EXIT.failed : isOpening ? EXIT.stillRunning : EXIT.done,
	};
}
