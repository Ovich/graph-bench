// calls (calls plan §3): a run's model calls, tools and custom events, folded from the bench's own runs' streams,
// read from an outside run's state at its end, and read back by show and the read API. Imports neither runs/,
// discovery/ nor instance/: it is handed what it folds.
import {
	type CallDetail,
	type CallRow,
	EXIT,
	type VerbAnswer,
} from "@graph-bench/contracts";
import type { ServerConnection } from "@graph-bench/langgraph";
import { answerOf } from "../lib/verb-answers";
import { CallFold, type CallsContext, type CallsRun } from "./call-fold";
import {
	callAddressOf,
	runCallsPart,
	type ShowOptions,
	showCallForm,
} from "./call-show";
import { detailOf, rowOf } from "./call-views";
import { callsFromState } from "./state-calls";

export type { CallsPart, RunOutcome } from "./call-fold";
export { countsLine } from "./call-show";

function follow(context: CallsContext, run: CallsRun): CallFold {
	return new CallFold(context, run);
}

function rows(context: CallsContext, run: CallsRun): CallRow[] {
	const held = context.records.runs.get(run);
	if (!held) return [];
	return context.records.calls.of(run).map((call) => rowOf(held, call));
}

function detail(
	context: CallsContext,
	run: CallsRun,
	n: number,
): CallDetail | null {
	const held = context.records.runs.get(run);
	const call = held ? context.records.calls.get(run, n) : undefined;
	return held && call ? detailOf(held, call) : null;
}

function summary(
	context: CallsContext,
	run: CallsRun,
): { calls: number; tools: number } {
	return context.records.calls.countsOf(run);
}

/**
 * `show` on `<graph>/<run>` (its calls' part: lines and `next:`, kind `calls`) or `<graph>/<run>/<call>[:<block>]`
 * (the call or block whole); the run must be one the records hold, resolved by the caller.
 */
function show(
	context: CallsContext,
	address: string,
	options: ShowOptions & { json?: boolean } = {},
): VerbAnswer {
	const inside = callAddressOf(address);
	const [graphId = "", name = ""] = address
		.replace(/^gbench:\/\/[^/]+\//, "")
		.split("/");
	const run = context.records.runs.get(
		inside ? { graphId: inside.graphId, name: inside.run } : { graphId, name },
	);
	if (!run)
		return answerOf(
			context,
			"show",
			`no run ${graphId}/${name}`,
			["gbench show '@interrupted'"],
			EXIT.refused,
		);
	if (inside) return showCallForm(context, run, address, options);
	const part = runCallsPart(context, run);
	return answerOf(
		context,
		"calls",
		part.lines.join("\n"),
		part.next,
		EXIT.done,
		{ calls: rows(context, run) },
	);
}

export const Calls = {
	follow,
	fromState: (context: CallsContext, run: CallsRun, server: ServerConnection) =>
		callsFromState(context, run, server),
	show,
	summary,
	rows,
	detail,
};
