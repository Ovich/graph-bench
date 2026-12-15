// `gbench wait '@exp' [--for <s>]` (D17, D35 (3)): 0 once nothing waits for the human (agreed, no stop due, not
// paused, no keep, proposal or calibration of theirs open), 7 when still waiting at its bound, each named, 2 with no open
// experiment.
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { refused } from "../lib/verb-answers";
import type { ExperimentRecord } from "../records";
import {
	HELP_LINE,
	WAIT_DEFAULT_S,
	WAIT_LINE,
	WAIT_MOST_S,
	WAIT_POLL_MS,
} from "./consts";
import { namedReasons, shownStateOf, stateWords } from "./experiment-state";
import {
	type ExperimentVerbContext,
	experimentAnswer,
} from "./experiment-verbs";
import { humanWaitsOf } from "./experiment-waits";

const WAITING_STATES = new Set(["proposed", "paused"]);

/** The bound asked, in ms: the default when none, at most WAIT_MOST_S. */
export function waitBoundMs(
	typed: string | boolean | undefined,
): number | string {
	if (typed === undefined) return WAIT_DEFAULT_S * 1000;
	const seconds = Number(typed);
	if (typeof typed !== "string" || !(seconds > 0))
		return `--for takes seconds above 0, not ${String(typed)}`;
	return Math.min(seconds, WAIT_MOST_S) * 1000;
}

export async function waitedOnHuman(
	context: ExperimentVerbContext,
	forMs: number,
): Promise<VerbAnswer> {
	const opened = context.records.experiments.current();
	if (!opened)
		return refused(context, "wait", "no open experiment", [HELP_LINE]);
	const deadline = performance.now() + forMs;
	for (;;) {
		const experiment = context.records.experiments.get(
			opened.id,
		) as ExperimentRecord;
		const shown = namedReasons(
			context,
			experiment,
			shownStateOf(context, experiment),
		);
		const waits = humanWaitsOf(context, experiment);
		if (
			(!WAITING_STATES.has(shown.state) && !waits.length) ||
			experiment.state === "ended"
		)
			return {
				...experimentAnswer(
					context,
					experiment.id,
					`nothing waits for the human: ${stateWords(shown)}`,
					["gbench show '@exp'"],
				),
				kind: "wait",
			};
		if (performance.now() >= deadline)
			return {
				...experimentAnswer(
					context,
					experiment.id,
					[
						`still ${shown.state === "paused" || !waits.length ? stateWords(shown) : "waiting for the human"}`,
						...waits.map((each) => `  ${each}`),
					].join("\n"),
					[WAIT_LINE],
					EXIT.waitingOnHuman,
				),
				kind: "wait",
			};
		await Bun.sleep(
			Math.min(WAIT_POLL_MS, Math.max(0, deadline - performance.now())),
		);
	}
}
