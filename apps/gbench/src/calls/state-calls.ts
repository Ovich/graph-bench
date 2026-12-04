// A run's calls read from its thread's history once it ended (calls#D18, #D35): each AI message first present in a
// checkpoint of this run is a call, with what the state keeps of it: model, usage, answer; no request, no timing.
// An outside run has only these. A bench run closed from its thread after the bench was down keeps what its stream
// gave: a call whose message the state holds is completed from it, a message the stream never showed is added.
import {
	type AiMessage,
	ChatMessages,
	type ServerConnection,
	type ThreadState,
	Threads,
} from "@graph-bench/langgraph";
import type { CallRecord } from "../records";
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

type StateCall = { ai: AiMessage; node: string; step: number };

/** The AI messages first present in this run's checkpoints, in the order they first appear (calls#D11, #D18). */
function stateCallsOf(
	history: ThreadState[],
	run: { runId: string; startedAt: string; endedAt?: string },
): StateCall[] {
	const oldestFirst = history.slice().reverse();
	const isThisRun = ofThisRun(oldestFirst, run);
	const seen = new Set<string>();
	const found: StateCall[] = [];
	oldestFirst.forEach((state, at) => {
		const previous = oldestFirst[at - 1];
		for (const ai of aiMessagesOf(state.values)) {
			const key = ai.id ?? JSON.stringify(ai.message);
			if (seen.has(key)) continue;
			seen.add(key);
			if (!isThisRun(state)) continue;
			const node =
				previous?.next.length === 1 ? (previous.next[0] ?? "—") : "—";
			const step =
				typeof state.metadata?.step === "number" ? state.metadata.step : 0;
			found.push({ ai, node, step });
		}
	});
	return found;
}

/**
 * The message ids a recorded call answers to (D35): the state message it was read from; else its stream answer's, its
 * first chunk's (JS `msg_…`), or those its start named (Python's, chat-events' `stateMessageIds`), kept in its parameters.
 */
function messageIdsOf(call: CallRecord): string[] {
	if (call.source === "state") return call.lcRunId ? [call.lcRunId] : [];
	const textAt = (value: unknown, key: string): string[] => {
		const held = (value as Record<string, unknown> | undefined)?.[key];
		return typeof held === "string" ? [held] : [];
	};
	return [
		...textAt(call.response, "messageId"),
		...textAt(call.params, "messageId"),
		...(((call.params as { stateMessageIds?: unknown } | undefined)
			?.stateMessageIds as string[] | undefined) ?? []),
	];
}

function answerOf(ai: AiMessage) {
	return {
		response: { ...ai.message, stopReason: ai.stopReason, messageId: ai.id },
		...(ai.usage ? { usage: ai.usage } : {}),
		...(ai.responseUsage ? { responseUsage: ai.responseUsage } : {}),
	};
}

export async function callsFromState(
	context: CallsContext,
	run: CallsRun,
	server: ServerConnection,
): Promise<void> {
	const row = context.records.runs.get(run);
	if (!row) return;
	const history = await Threads.history(server, row.threadId, {
		limit: HISTORY_STATES_MAX,
	}).catch(() => undefined);
	if (!history) return;
	const recorded = context.records.calls
		.of(run)
		.filter((call) => call.n !== undefined);
	const byMessageId = new Map(
		recorded.flatMap((call) =>
			messageIdsOf(call).map((id) => [id, call] as const),
		),
	);
	let n = Math.max(0, ...recorded.map((call) => call.n ?? 0));
	for (const { ai, node, step } of stateCallsOf(history, row)) {
		const held = ai.id ? byMessageId.get(ai.id) : undefined;
		if (held) {
			// D35: a stream row keeps its own data; its answer, usage and stop come from the state when its end was not seen
			if (held.source === "live" && held.state !== "ended")
				context.records.calls.update(run, held.seq, {
					...answerOf(ai),
					params: { ...(held.params as object), readFromState: true },
					state: "ended",
					error: undefined,
				});
			continue;
		}
		n++;
		context.records.calls.add(run, {
			kind: "model",
			n,
			...(ai.id ? { lcRunId: ai.id } : {}),
			node,
			path: [node],
			step,
			...(ai.model ? { model: ai.model } : {}),
			params: { model: ai.model },
			...answerOf(ai),
			state: "ended",
			source: "state",
		});
	}
}
