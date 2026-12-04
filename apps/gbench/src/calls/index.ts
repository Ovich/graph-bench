// calls (calls plan §3): a run's model calls, tools and custom events, folded from the bench's own runs' streams,
// read from an outside run's state at its end, and read back by show and the read API. Imports neither runs/,
// discovery/ nor instance/: it is handed what it folds.
import type { CallDetail, CallRow, VerbAnswer } from "@graph-bench/contracts";
import type { ServerConnection } from "@graph-bench/langgraph";
import type { RunRow } from "../records";
import { CallFold, type CallsContext, type CallsRun } from "./call-fold";
import {
	type RunCallsPart,
	readFromStateOf,
	runCallsPart,
	type ShowOptions,
	showCallForm,
} from "./call-show";
import {
	callCountsOf,
	callsFromOf,
	detailOf,
	type RunFacts,
	requestOf,
	rowOf,
} from "./call-views";
import { callsFromState } from "./state-calls";

export type { CallsPart, RunOutcome } from "./call-fold";
export { countsLine, type RunCallsPart } from "./call-show";
export type { CallFacts, RequestMarker, RunFacts } from "./call-views";

function follow(context: CallsContext, run: CallsRun): CallFold {
	return new CallFold(context, run);
}

function rows(
	context: CallsContext,
	run: CallsRun,
	facts?: RunFacts,
): CallRow[] {
	const held = context.records.runs.get(run);
	if (!held) return [];
	return context.records.calls.of(run).map((call) => rowOf(held, call, facts));
}

function detail(
	context: CallsContext,
	run: CallsRun,
	n: number,
	facts?: RunFacts,
): CallDetail | null {
	const held = context.records.runs.get(run);
	const call = held ? context.records.calls.get(run, n) : undefined;
	return held && call ? detailOf(held, call, facts) : null;
}

function summary(
	context: CallsContext,
	run: CallsRun,
): { calls: number; tools: number } {
	return callCountsOf(context, run);
}

/** A run's calls for its show (calls#D19): the lines after sprint 2's, their `next:`, the rows for its JSON. */
function runPart(
	context: CallsContext,
	run: RunRow,
	facts?: RunFacts,
): RunCallsPart {
	return runCallsPart(context, run, facts);
}

/** `show <graph>/<run>/<call>[:<block>]` on a run the caller resolved, `part` what follows the run (calls#D19). */
function show(
	context: CallsContext,
	run: RunRow,
	part: string,
	options: ShowOptions = {},
	facts?: RunFacts,
): VerbAnswer {
	return showCallForm(context, run, part, { ...options, facts });
}

export const Calls = {
	follow,
	fromState: (context: CallsContext, run: CallsRun, server: ServerConnection) =>
		callsFromState(context, run, server),
	runPart,
	from: callsFromOf,
	readFromState: readFromStateOf,
	show,
	summary,
	rows,
	detail,
	/** A call's request blocks and its `cache_control` markers, in API order (cost-cache#D14). */
	request: requestOf,
};
