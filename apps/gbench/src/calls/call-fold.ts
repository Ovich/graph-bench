// A followed run's stream folded into its calls (calls#D1, #D11, #D12, #D16, #D17, #D25; large-state#D16): `events` parts become
// model calls and tools, `custom` parts custom rows placed by their namespace; a run's end fails what still answers.
import { isLiveRow, type RunStatus } from "@graph-bench/contracts";
import {
	type ChatEvent,
	ChatEvents,
	ChatReplies,
} from "@graph-bench/langgraph";
import type { CallChange, CallRecord, Records } from "../records";
import { END_NOT_SEEN } from "./consts";

export interface CallsRun {
	graphId: string;
	name: string;
}

export interface CallsContext {
	records: Records;
}

/** A stream part as `runs/` hands it: its mode, its namespace, its data. */
export interface CallsPart {
	event: string;
	namespace: string[];
	data: unknown;
}

export interface RunOutcome {
	status: RunStatus;
	error?: string;
}

/** `research:<id>|think:<id>` → `["research", "think"]`. */
export function pathOfNamespace(namespace: string[]): string[] {
	return namespace
		.flatMap((part) => part.split("|"))
		.filter(Boolean)
		.map((part) => part.split(":")[0] ?? part);
}

/**
 * The task a call ran in: the id that ends its namespace, `research:<id>|think:<id>`; none where a segment has no id.
 * `copyId`: inside a subgraph, the id of the first segment, which names the parallel copy of the outer node.
 */
export function taskFieldOf(checkpointNs: string): {
	taskId?: string;
	copyId?: string;
} {
	const ids = checkpointNs
		.split("|")
		.filter((part) => part.includes(":"))
		.map((part) => part.split(":").at(-1));
	const taskId = ids.at(-1);
	if (!taskId) return {};
	const copyId = ids.length > 1 ? ids[0] : undefined;
	return { taskId, ...(copyId ? { copyId } : {}) };
}

type Timing = Pick<
	CallChange,
	"firstContentMs" | "firstThinkingMs" | "firstTextMs" | "lastChunkMs"
>;

/** A timing column set only for a part received live (calls#D3): a replayed one leaves it as it was. */
function timeAt<K extends "sentMs" | "endedMs">(
	column: K,
	atMs: number | null,
): Partial<Record<K, number>> {
	return atMs === null ? {} : ({ [column]: atMs } as Record<K, number>);
}

export class CallFold {
	private readonly seqByLcRun = new Map<string, number>();
	private readonly timingBySeq = new Map<number, Timing>();
	private readonly idSeen = new Set<number>();
	/** Each answering call's streamed content blocks and tool_call_chunks, assembled at its end (large-state#D16). */
	private readonly streamedByLcRun = new Map<
		string,
		{ content: unknown[]; toolCallChunks: unknown[] }
	>();
	private readonly startedAtMs: number;

	constructor(
		private readonly context: CallsContext,
		private readonly run: CallsRun,
	) {
		const startedAt = context.records.runs.get(run)?.startedAt;
		this.startedAtMs = startedAt ? Date.parse(startedAt) : Date.now();
	}

	/**
	 * Every part of the run's stream; what is not a call, a tool or a custom event is ignored. `arrivedAtMs` null: the
	 * part was replayed after a rejoin, not received live, so it sets no time (calls#D3, T14).
	 */
	part(part: CallsPart, arrivedAtMs: number | null): void {
		const atMs =
			arrivedAtMs === null ? null : Math.max(0, arrivedAtMs - this.startedAtMs);
		if (part.event === "custom") {
			this.custom(part, atMs);
			return;
		}
		const event = ChatEvents.of(part);
		if (event) this.take(event, atMs);
	}

	/** The run ended: a call or tool still answering fails, with the run's error when it failed (calls#D17). */
	end(outcome: RunOutcome): void {
		const error =
			outcome.status === "error" || outcome.status === "timeout"
				? (outcome.error ?? "the run failed")
				: END_NOT_SEEN;
		for (const call of this.context.records.calls.of(this.run))
			if (isLiveRow(call))
				this.context.records.calls.update(this.run, call.seq, {
					state: "failed",
					error,
				});
	}

	private take(event: ChatEvent, atMs: number | null): void {
		switch (event.kind) {
			case "chat-model-start":
				this.seqByLcRun.set(
					event.lcRunId,
					this.context.records.calls.add(this.run, {
						kind: "model",
						n: this.nextNumber(),
						lcRunId: event.lcRunId,
						node: event.at.node,
						path: pathOfNamespace([event.at.checkpointNs]),
						step: event.at.step,
						...(event.model ? { model: event.model } : {}),
						...(event.provider ? { provider: event.provider } : {}),
						params: {
							model: event.model,
							provider: event.provider,
							maxTokens: event.maxTokens,
							temperature: event.temperature,
							...(event.stateMessageIds.length
								? { stateMessageIds: event.stateMessageIds }
								: {}),
							...(event.labels.length ? { labels: event.labels } : {}),
							...taskFieldOf(event.at.checkpointNs),
						},
						context: event.messages,
						// call-labs#D34: the start's messages as received, a lab's exact rebuild
						rawInput: event.rawMessages,
						...timeAt("sentMs", atMs),
						state: "answering",
						source: "live",
					}),
				);
				return;
			case "chat-model-chunk":
				this.messageIdSeen(event.lcRunId, event.messageId);
				this.chunk(event.lcRunId, event.blocks, atMs);
				this.streamed(event.lcRunId, event.content, event.toolCallChunks);
				return;
			case "chat-model-end": {
				const streamedReply = this.takeStreamed(event.lcRunId);
				this.change(event.lcRunId, {
					response: {
						...event.output,
						parts: streamedReply?.content.length
							? ChatReplies.fromStream(
									streamedReply.content,
									streamedReply.toolCallChunks,
								)
							: event.output.parts,
						stopReason: event.stopReason,
						messageId: event.messageId,
						// an end with no chunk before it is a call made without streaming (US5, one-design#D7)
						streamed: streamedReply !== undefined,
					},
					usage: event.usage,
					responseUsage: event.responseUsage,
					...timeAt("endedMs", atMs),
					state: "ended",
				});
				return;
			}
			case "tool-start":
				this.seqByLcRun.set(
					event.lcRunId,
					this.context.records.calls.add(this.run, {
						kind: "tool",
						lcRunId: event.lcRunId,
						node: event.at.node,
						path: pathOfNamespace([event.at.checkpointNs]),
						step: event.at.step,
						model: event.name,
						context: event.input,
						...timeAt("sentMs", atMs),
						state: "running",
						source: "live",
					}),
				);
				return;
			case "tool-end":
				this.change(event.lcRunId, {
					response: event.output,
					...timeAt("endedMs", atMs),
					state: "ended",
				});
				return;
		}
	}

	private custom(part: CallsPart, atMs: number | null): void {
		const path = pathOfNamespace(part.namespace);
		this.context.records.calls.add(this.run, {
			kind: "custom",
			node: path.at(-1) ?? "—",
			path,
			step: 0,
			response: part.data,
			...timeAt("sentMs", atMs),
			...timeAt("endedMs", atMs),
			state: "ended",
			source: "live",
		});
	}

	private chunk(lcRunId: string, blocks: string[], atMs: number | null): void {
		const seq = this.seqOf(lcRunId);
		if (seq === undefined || blocks.length === 0 || atMs === null) return;
		const timing = this.timingBySeq.get(seq) ?? {};
		const next: Timing = {
			firstContentMs: timing.firstContentMs ?? atMs,
			...(blocks.includes("thinking")
				? { firstThinkingMs: timing.firstThinkingMs ?? atMs }
				: {}),
			...(blocks.includes("text")
				? { firstTextMs: timing.firstTextMs ?? atMs }
				: {}),
			lastChunkMs: atMs,
		};
		this.timingBySeq.set(seq, { ...timing, ...next });
		this.context.records.calls.update(this.run, seq, next);
	}

	private streamed(
		lcRunId: string,
		content: unknown[],
		toolCallChunks: unknown[],
	): void {
		if (content.length === 0 && toolCallChunks.length === 0) return;
		const held = this.streamedByLcRun.get(lcRunId) ?? {
			content: [],
			toolCallChunks: [],
		};
		held.content.push(...content);
		held.toolCallChunks.push(...toolCallChunks);
		this.streamedByLcRun.set(lcRunId, held);
	}

	/** What the call's chunks streamed, taken at its end; undefined when no chunk came (a call made without streaming, D5, D16). */
	private takeStreamed(lcRunId: string) {
		const held = this.streamedByLcRun.get(lcRunId);
		this.streamedByLcRun.delete(lcRunId);
		return held;
	}

	/** The answer's message id, kept from its first chunk, so a state read finds a call whose end was not seen (D35). */
	private messageIdSeen(lcRunId: string, messageId: string | null): void {
		const seq = this.seqOf(lcRunId);
		if (seq === undefined || messageId === null || this.idSeen.has(seq)) return;
		this.idSeen.add(seq);
		const params = this.context.records.calls
			.of(this.run)
			.find((call) => call.seq === seq)?.params;
		this.context.records.calls.update(this.run, seq, {
			params: { ...(params as object), messageId },
		});
	}

	private change(lcRunId: string, change: CallChange): void {
		const seq = this.seqOf(lcRunId);
		if (seq !== undefined)
			this.context.records.calls.update(this.run, seq, change);
	}

	/** A row this fold did not start (a rejoin after an instance restart) is found by its LangChain run id (calls#D12). */
	private seqOf(lcRunId: string): number | undefined {
		const known = this.seqByLcRun.get(lcRunId);
		if (known !== undefined) return known;
		const held = this.context.records.calls
			.of(this.run)
			.find((call: CallRecord) => call.lcRunId === lcRunId)?.seq;
		if (held !== undefined) this.seqByLcRun.set(lcRunId, held);
		return held;
	}

	private nextNumber(): number {
		const numbers = this.context.records.calls
			.of(this.run)
			.flatMap((call) => (call.n === undefined ? [] : [call.n]));
		return Math.max(0, ...numbers) + 1;
	}
}
