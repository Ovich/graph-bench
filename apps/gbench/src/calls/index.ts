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
import { callCountsOf, callsFromOf, detailOf, rowOf } from "./call-views";
import { callsFromState } from "./state-calls";

export type { CallsPart, RunOutcome } from "./call-fold";
export { countsLine, type RunCallsPart } from "./call-show";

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
	return callCountsOf(context, run);
}

/** A run's calls for its show (calls#D19): the lines after sprint 2's, their `next:`, the rows for its JSON. */
function runPart(context: CallsContext, run: RunRow): RunCallsPart {
	return runCallsPart(context, run);
}

/** `show <graph>/<run>/<call>[:<block>]` on a run the caller resolved, `part` what follows the run (calls#D19). */
function show(
	context: CallsContext,
	run: RunRow,
	part: string,
	options: ShowOptions = {},
): VerbAnswer {
	return showCallForm(context, run, part, options);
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
};
