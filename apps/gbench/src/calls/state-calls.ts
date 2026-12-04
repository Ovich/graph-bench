// An outside run's calls read from its thread's history once it ended (calls#D18): each AI message first present in a
// checkpoint of this run is a call, with what the state keeps of it: model, usage, answer; no request, no timing.
import {
	ChatMessages,
	type ServerConnection,
	type ThreadState,
	Threads,
} from "@graph-bench/langgraph";
import type { CallsContext, CallsRun } from "./call-fold";
import { HISTORY_STATES_MAX } from "./consts";

/** The AI messages of every top-level list of a checkpoint's values. */
function aiMessagesOf(values: unknown) {
	if (typeof values !== "object" || values === null) return [];
	return Object.values(values).flatMap((value) =>
		Array.isArray(value) ? ChatMessages.aiOf(value) : [],
	);
}

/** Whether a checkpoint is this run's: its `run_id`, or when no checkpoint carries one, its time within the run. */
function ofThisRun(
	history: ThreadState[],
	run: { runId: string; startedAt: string; endedAt?: string },
): (state: ThreadState) => boolean {
	const carriesRunIds = history.some(
		(state) => typeof state.metadata?.run_id === "string",
	);
	if (carriesRunIds) return (state) => state.metadata?.run_id === run.runId;
	const from = Date.parse(run.startedAt);
	const to = run.endedAt ? Date.parse(run.endedAt) : Number.POSITIVE_INFINITY;
	return (state) => {
		const at = state.created_at ? Date.parse(state.created_at) : Number.NaN;
		return at >= from && at <= to;
	};
}

export async function callsFromState(
	context: CallsContext,
	run: CallsRun,
	server: ServerConnection,
): Promise<void> {
	const row = context.records.runs.get(run);
	if (!row || context.records.calls.of(run).length > 0) return;
	const history = await Threads.history(server, row.threadId, {
		limit: HISTORY_STATES_MAX,
	}).catch(() => undefined);
	if (!history) return;
	const oldestFirst = history.slice().reverse();
	const isThisRun = ofThisRun(oldestFirst, row);
	const seen = new Set<string>();
	let n = 0;
	oldestFirst.forEach((state, at) => {
		const previous = oldestFirst[at - 1];
		for (const ai of aiMessagesOf(state.values)) {
			const key = ai.id ?? JSON.stringify(ai.message);
			if (seen.has(key)) continue;
			seen.add(key);
			if (!isThisRun(state)) continue;
			const node =
				previous?.next.length === 1 ? (previous.next[0] ?? "—") : "—";
			n++;
			context.records.calls.add(run, {
				kind: "model",
				n,
				...(ai.id ? { lcRunId: ai.id } : {}),
				node,
				path: [node],
				step:
					typeof state.metadata?.step === "number" ? state.metadata.step : 0,
				...(ai.model ? { model: ai.model } : {}),
				params: { model: ai.model },
				response: { ...ai.message, stopReason: ai.stopReason },
				...(ai.usage ? { usage: ai.usage } : {}),
				...(ai.responseUsage ? { responseUsage: ai.responseUsage } : {}),
				state: "ended",
				source: "state",
			});
		}
	});
}
