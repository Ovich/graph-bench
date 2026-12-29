// A run's calls as the read API and show read them (calls#D11, #D13, #D14, #D15, #D16): rows in run order, a call
// whole with its blocks addressed as Anthropic's request lays them out.

import {
	type Block,
	type CachedPrefixEnd,
	type CallCost,
	type CallDetail,
	type CallParameters,
	type CallRow,
	type CallsFrom,
	type CallTools,
	type Cause,
	callNumberOf,
	isModelCall,
	type Outcome,
	type Usage,
} from "@graph-bench/contracts";
import {
	ChatReplies,
	ChatUsage,
	type Message,
	type Part,
} from "@graph-bench/langgraph";
import { CHARS_PER_TOKEN } from "../lib/answer-cap";
import { type CallRecord, isHookRun } from "../records";
import type { CallsContext, CallsRun } from "./call-fold";
import { labelsOfCall } from "./call-labels";
import { capturedFactsOf } from "./captured-facts";
import { capturedRequestOf, partOfBlock } from "./captured-request";
import { NOT_IN_STREAM, PREVIEW_CHARS } from "./consts";
import type { Fields } from "./json-fields";
import {
	captureOf,
	type ReadCall,
	readCallsOf,
	streamedOf,
} from "./read-calls";
import { isAbnormalStop } from "./stop-reasons";

const fieldsOf = (value: unknown): Fields =>
	typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Fields)
		: {};

/** A stored response: the decoded output message, its stop reason beside it. */
type StoredResponse = Message & { stopReason?: string | null };

const isMessage = (value: unknown): value is StoredResponse =>
	Array.isArray(fieldsOf(value).parts);

/** A call's reply, re-assembled per content block when read: a record stored before large-state#D5 needs no migration. */
function replyOf(call: CallRecord): StoredResponse | undefined {
	if (!isMessage(call.response)) return undefined;
	return {
		...call.response,
		parts: ChatReplies.reassembled(call.response.parts),
	};
}

export function partText(part: Part): string {
	switch (part.type) {
		case "text":
		case "thinking":
			return part.text;
		case "tool_use":
			return `${part.name} ${JSON.stringify(part.input ?? {})}`;
		case "tool_result":
			return typeof part.content === "string"
				? part.content
				: JSON.stringify(part.content);
		case "json":
			return JSON.stringify(part.value);
	}
}

/** The tools' names by the ids their `tool_use` asked with, what a `tool_result` answers. */
const toolNamesOf = (parts: Part[]): ReadonlyMap<string, string> =>
	new Map(
		parts.flatMap((part): [string, string][] =>
			part.type === "tool_use" && part.id ? [[part.id, part.name]] : [],
		),
	);

function blockOf(
	address: string,
	role: Block["role"],
	part: Part,
	names?: ReadonlyMap<string, string>,
): Block {
	const text = partText(part);
	const toolName =
		part.type === "tool_use"
			? part.name
			: part.type === "tool_result" && part.toolUseId
				? names?.get(part.toolUseId)
				: undefined;
	return {
		address,
		role,
		type: part.type,
		chars: text.length,
		...(part.cacheControl === undefined
			? {}
			: { cacheMarker: { ttl: ttlOf(part.cacheControl) } }),
		...(toolName ? { toolName } : {}),
		text,
	};
}

/** The request's own `cache_control`: the marker of its last message block, one with no marker of its own. */
function withOwnMarker(blocks: Block[], ownMarker: unknown): Block[] {
	const last = blocks.at(-1);
	if (!ownMarker || !last?.address.startsWith("messages[") || last.cacheMarker)
		return blocks;
	return [
		...blocks.slice(0, -1),
		{ ...last, cacheMarker: { ttl: ttlOf(ownMarker), isAutomatic: true } },
	];
}

/** A tool of the request as a block, its text its JSON. */
function toolBlockOf(definition: unknown, index: number): Block {
	const text = JSON.stringify(definition, null, 2);
	const { name, cache_control } = fieldsOf(definition);
	return {
		address: `tools[${index}]`,
		role: "tool",
		type: "json",
		chars: text.length,
		...(cache_control === undefined
			? {}
			: { cacheMarker: { ttl: ttlOf(cache_control) } }),
		...(typeof name === "string" ? { toolName: name } : {}),
		text,
	};
}

/**
 * Everything the model reads of a request's body, in one list: each tool, the system prompt, the answer format, the
 * messages, each block addressed where it is in the body (a turn is never merged with the next).
 */
export function blocksOfBody(body: Record<string, unknown>): Block[] {
	const partsOf = (content: unknown): Part[] =>
		typeof content === "string"
			? [{ type: "text", text: content }]
			: Array.isArray(content)
				? content.map(partOfBlock)
				: [];
	const turns = (Array.isArray(body.messages) ? body.messages : []).map(
		(message) => fieldsOf(message),
	);
	const names = toolNamesOf(turns.flatMap((turn) => partsOf(turn.content)));
	const format = fieldsOf(body.output_config).format;
	const formatText = JSON.stringify(format, null, 2);
	const messages = turns.flatMap((turn, i) =>
		partsOf(turn.content).map((part, j) =>
			blockOf(
				`messages[${i}].content[${j}]`,
				turn.role === "assistant" ? "assistant" : "user",
				part,
				names,
			),
		),
	);
	return [
		...(Array.isArray(body.tools) ? body.tools.map(toolBlockOf) : []),
		...partsOf(body.system).map((part, j) =>
			blockOf(`system[${j}]`, "system", part),
		),
		...(format === undefined
			? []
			: [
					{
						address: "output_config.format",
						role: "answer format" as const,
						type: "json" as const,
						chars: formatText.length,
						text: formatText,
					},
				]),
		...withOwnMarker(messages, body.cache_control),
	];
}

/**
 * The context's blocks (calls#D13): the system messages' parts lifted out as `system[j]`, then Anthropic's `messages`,
 * consecutive tool and user messages merged into one user message, each part `messages[i].content[j]`.
 */
function contextBlocksOf(messages: Message[]): Block[] {
	const system = messages
		.filter((message) => message.role === "system")
		.flatMap((message) => message.parts)
		.map((part, j) => blockOf(`system[${j}]`, "system", part));
	const merged: { role: "user" | "assistant"; parts: Part[] }[] = [];
	for (const message of messages) {
		if (message.role === "system") continue;
		const role = message.role === "assistant" ? "assistant" : "user";
		const last = merged.at(-1);
		if (last && last.role === role) last.parts.push(...message.parts);
		else merged.push({ role, parts: [...message.parts] });
	}
	const names = toolNamesOf(merged.flatMap((message) => message.parts));
	return [
		...system,
		...merged.flatMap((message, i) =>
			message.parts.map((part, j) =>
				blockOf(`messages[${i}].content[${j}]`, message.role, part, names),
			),
		),
	];
}

/** A `cache_control` part of the request, by its block's index in `contextBlocksOf`'s order (cost-cache#D14). */
export interface RequestMarker {
	block: number;
	ttl: "5m" | "1h";
	/** Set by the request's own `cache_control`: it moves with the last block, whatever that is. */
	moves?: true;
}

/**
 * The request's blocks and its markers, in API order: the system parts, then the other messages' parts. A `cache_control`
 * of the request's own is a marker on its last block, where the API puts it.
 */
export function requestOf(
	call: CallRecord,
	ownMarker?: unknown,
): {
	blocks: Block[];
	markers: RequestMarker[];
} {
	if (!Array.isArray(call.context)) return { blocks: [], markers: [] };
	const messages = call.context as Message[];
	const parts = [
		...messages.filter((message) => message.role === "system"),
		...messages.filter((message) => message.role !== "system"),
	].flatMap((message) => message.parts);
	const markers = parts.flatMap((part, block): RequestMarker[] =>
		part.cacheControl === undefined
			? []
			: [{ block, ttl: ttlOf(part.cacheControl) }],
	);
	const last = parts.length - 1;
	if (ownMarker && last >= 0 && markers.at(-1)?.block !== last)
		markers.push({ block: last, ttl: ttlOf(ownMarker), moves: true });
	return { blocks: contextBlocksOf(messages), markers };
}

const ttlOf = (cacheControl: unknown): "5m" | "1h" =>
	fieldsOf(cacheControl).ttl === "1h" ? "1h" : "5m";

function responseBlocksOf(response: StoredResponse | undefined): Block[] {
	if (!response) return [];
	return response.parts.map((part, j) =>
		blockOf(`response.content[${j}]`, "assistant", part),
	);
}

const numberAt = (fields: Fields, key: string): number | undefined =>
	typeof fields[key] === "number" ? (fields[key] as number) : undefined;

function cut(text: string, most: number): string {
	return text.length > most ? `${text.slice(0, most - 1)}…` : text;
}

function previewOf(value: unknown): string {
	return cut(
		typeof value === "string" ? value : JSON.stringify(value ?? null),
		PREVIEW_CHARS,
	);
}

/** What names a row: a model call's model, a tool's name, nothing for a custom row (calls#D21). */
function namedOf(call: CallRecord): { model?: string; name?: string } {
	if (!call.model) return {};
	switch (call.kind) {
		case "model":
			return { model: call.model };
		case "tool":
			return { name: call.model };
		case "custom":
			return {};
	}
}

/** A tool's output or a custom event's data, cut, for its row; a model call has its blocks instead. */
function previewFieldOf(call: CallRecord): { preview?: string } {
	if (isModelCall(call) || call.response === undefined) return {};
	return { preview: previewOf(call.response) };
}

/**
 * What cache/ and cost/ found of a model call, handed in by runs/ and instance/ (cost-cache §3 *Composition*): calls/
 * imports neither.
 */
export interface CallFacts {
	outcome: Outcome;
	cause: Cause | null;
	read: number | null;
	written: number | null;
	split: Usage["split"];
	cost: CallCost;
	/** The cost as the CLI prints it, in cost/'s words. */
	costText: string;
	/** The cost in its four parts, as the CLI prints them; absent when not priced. */
	costByKindText?: string;
}

/** A run's facts by call number, `0001`. */
export type RunFacts = Map<string, CallFacts>;

const factsAt = (n: number, facts: RunFacts | undefined) =>
	facts?.get(callNumberOf(n));

/** What a row says of the call's cache and cost. */
const factFieldsOf = (found: CallFacts) => ({
	read: found.read,
	written: found.written,
	cost: found.cost.cost,
	...(found.cost.dollars ? { dollars: found.cost.dollars } : {}),
	...(found.cost.why ? { costWhy: found.cost.why } : {}),
	outcome: found.outcome,
});

/** Rows read without their facts, with them. */
export const withFactsOf = (rows: CallRow[], facts: RunFacts): CallRow[] =>
	rows.map((row) => {
		const found = row.n === undefined ? undefined : factsAt(row.n, facts);
		return found ? { ...row, ...factFieldsOf(found) } : row;
	});

/** A model call's first own label, for the row (NEW-21). */
function labelOfRow(call: CallRecord): { label?: string } {
	const [label] = call.kind === "model" ? labelsOfCall(call.params) : [];
	return label ? { label } : {};
}

/** A call's row; `read` is what the hook captured of it, when the caller has it: its capture, effort and task. */
export function rowOf(
	run: CallsRun & { startedAt: string },
	call: CallRecord,
	facts?: RunFacts,
	read?: ReadCall,
): CallRow {
	const found = call.n === undefined ? undefined : factsAt(call.n, facts);
	const capture = read && call.kind === "model" ? captureOf(read) : undefined;
	const effort = read ? effortOf(read) : undefined;
	const ownTask = fieldsOf(call.params).taskId;
	const taskId =
		read?.captured?.last.taskId ??
		(typeof ownTask === "string" ? ownTask : undefined);
	const usage = fieldsOf(call.usage);
	const startedAtMs = Date.parse(run.startedAt);
	const response = replyOf(call);
	const streamed = call.kind === "model" ? streamedOf(call) : undefined;
	const inputTokens = numberAt(usage, "input_tokens");
	const outputTokens = numberAt(usage, "output_tokens");
	return {
		seq: call.seq,
		kind: call.kind,
		...(call.n === undefined
			? { number: null }
			: {
					n: call.n,
					number: callNumberOf(call.n),
					address: `${run.graphId}/${run.name}/${callNumberOf(call.n)}`,
				}),
		node: call.node,
		...labelOfRow(call),
		...(read?.nestedRun ? { nestedRun: read.nestedRun } : {}),
		path: call.path.length ? call.path : [call.node],
		step: call.step,
		...namedOf(call),
		state: call.state,
		...(call.sentMs === undefined
			? {}
			: { sentAt: new Date(startedAtMs + call.sentMs).toISOString() }),
		...(call.sentMs !== undefined && call.endedMs !== undefined
			? { tookMs: call.endedMs - call.sentMs }
			: {}),
		...(streamed === undefined ? {} : { streamed }),
		...(streamed !== false &&
		call.sentMs !== undefined &&
		call.firstContentMs !== undefined
			? { firstTokenMs: call.firstContentMs - call.sentMs }
			: {}),
		...(inputTokens === undefined ? {} : { inputTokens }),
		...(outputTokens === undefined ? {} : { outputTokens }),
		tags: (response?.parts ?? []).flatMap((part) =>
			part.type === "tool_use" ? [`tool_use ${part.name}`] : [],
		),
		...(call.error ? { error: call.error } : {}),
		...previewFieldOf(call),
		...(call.kind === "custom"
			? { customKind: customKindOf(call.response) }
			: {}),
		source: call.source,
		...(capture ? { capture } : {}),
		...(effort ? { effort } : {}),
		...(taskId ? { taskId } : {}),
		...stopFieldsOf(call, response),
		...(found ? factFieldsOf(found) : {}),
	};
}

/** A model call's stop reason and whether it is abnormal (field-019#D1, #D13); a tool or a custom row has none. */
function stopFieldsOf(
	call: CallRecord,
	response: StoredResponse | undefined,
): Pick<CallRow, "stopReason" | "stopAbnormal"> {
	if (call.kind !== "model") return {};
	const stopReason = response?.stopReason ?? null;
	return {
		stopReason,
		...(isAbnormalStop(stopReason) ? { stopAbnormal: true } : {}),
	};
}

/** An exact call's effort, from its captured request; a call from the stream or state has none (field-019#D9). */
const effortOf = (read: ReadCall): string | undefined =>
	read.request?.parameters?.effort;

function parametersOf(read: ReadCall): CallParameters {
	const call = read.record;
	const params = fieldsOf(call.params);
	const text = (key: string) =>
		typeof params[key] === "string" ? (params[key] as string) : undefined;
	const model = text("model") ?? call.model;
	const provider = text("provider") ?? call.provider;
	const maxTokens = numberAt(params, "maxTokens");
	const temperature = numberAt(params, "temperature");
	return {
		...(model ? { model } : {}),
		...(provider ? { provider } : {}),
		...(maxTokens === undefined ? {} : { maxTokens }),
		...(temperature === undefined ? {} : { temperature }),
		notInStream: read.request ? [] : NOT_IN_STREAM,
		...(read.request?.parameters ?? {}),
	};
}

export function detailOf(
	run: CallsRun & { startedAt: string },
	read: ReadCall,
	facts?: RunFacts,
): CallDetail {
	const call = read.record;
	const found = call.n === undefined ? undefined : factsAt(call.n, facts);
	const response = replyOf(call);
	const messages = Array.isArray(call.context)
		? (call.context as Message[])
		: [];
	const context = withOwnMarker(
		contextBlocksOf(messages),
		read.captured
			? capturedRequestOf(read.captured.last)?.cacheControl
			: undefined,
	);
	const cachedPrefixEnd = cachedPrefixEndOf(call, context);
	return {
		row: rowOf(run, call, facts, read),
		parameters: parametersOf(read),
		context,
		response: responseBlocksOf(response),
		tools: read.request
			? { from: "request", definitions: read.request.tools ?? [] }
			: toolsOf(messages, response),
		...(cachedPrefixEnd ? { cachedPrefixEnd } : {}),
		timing: {
			...(call.sentMs === undefined ? {} : { sentMs: call.sentMs }),
			...(call.firstContentMs === undefined
				? {}
				: { firstContentMs: call.firstContentMs }),
			...(call.firstThinkingMs === undefined
				? {}
				: { firstThinkingMs: call.firstThinkingMs }),
			...(call.firstTextMs === undefined
				? {}
				: { firstTextMs: call.firstTextMs }),
			...(call.lastChunkMs === undefined
				? {}
				: { lastChunkMs: call.lastChunkMs }),
			...(call.endedMs === undefined ? {} : { endedMs: call.endedMs }),
		},
		...(response?.stopReason ? { stopReason: response.stopReason } : {}),
		...(call.usage === undefined ? {} : { usage: call.usage }),
		...(call.responseUsage === undefined
			? {}
			: { responseUsage: call.responseUsage }),
		outputFrom: ChatUsage.of(call.usage, call.responseUsage).outputFrom,
		capture: captureOf(read),
		...(read.captured ? { captured: capturedFactsOf(read.captured) } : {}),
		...(found
			? {
					split: found.split,
					cause: found.cause,
					...(found.cost.why ? { costWhy: found.cost.why } : {}),
				}
			: {}),
	};
}

export function runOf(context: CallsContext, run: CallsRun) {
	return context.records.runs.get(run);
}

/**
 * The run's model calls and tools (calls#D23, large-state#D6): the calls counted by the records; the tools as many as
 * the calls asked for (`tool_use` in their replies) or the tool rows, whichever is more (a graph may run its tools
 * outside LangChain's tool events).
 */
export function callCountsOf(
	context: CallsContext,
	run: CallsRun,
): { calls: number; tools: number } {
	const counts = context.records.calls.countsOf(run);
	const reads = readCallsOf(context.records, run);
	const hookOnly = reads.filter(
		(read) => read.joined === "seen by the hook only",
	).length;
	const toolUses = reads
		.map((read) => read.record)
		.filter(isModelCall)
		.reduce(
			(sum, call) =>
				sum +
				(replyOf(call)?.parts.filter((part) => part.type === "tool_use")
					.length ?? 0),
			0,
		);
	return {
		calls: counts.calls + hookOnly,
		tools: Math.max(counts.tools, toolUses),
	};
}

/**
 * The tools a call could use (large-state#D7): LangChain's stream never carries the request's definitions, so they
 * are the names its context and reply asked for in `tool_use`, said so.
 */
function toolsOf(
	messages: Message[],
	response: StoredResponse | undefined,
): CallTools {
	const parts = [
		...messages.flatMap((message) => message.parts),
		...(response?.parts ?? []),
	];
	const names = [
		...new Set(
			parts.flatMap((part) => (part.type === "tool_use" ? [part.name] : [])),
		),
	];
	return { from: "tool_use", names };
}

/**
 * Where the cached prefix ends (large-state#D8): on the last `cache_control` marker when the context shows one;
 * else inferred, the block where the cumulative token estimate reaches `cache_read_input_tokens +
 * cache_creation_input_tokens`. None when the call neither read nor wrote.
 */
function cachedPrefixEndOf(
	call: CallRecord,
	context: Block[],
): CachedPrefixEnd | null {
	const marked = context
		.filter((block) => block.cacheMarker && !block.cacheMarker.isAutomatic)
		.at(-1);
	if (marked) return { address: marked.address, inferred: false };
	const usage = ChatUsage.of(call.usage, call.responseUsage);
	const cachedTokens = usage.read + usage.written;
	if (cachedTokens <= 0 || context.length === 0) return null;
	let estimate = 0;
	for (const block of context) {
		estimate += Math.ceil(block.chars / CHARS_PER_TOKEN);
		if (estimate >= cachedTokens)
			return { address: block.address, inferred: true };
	}
	return { address: context.at(-1)?.address ?? "", inferred: true };
}

/** A custom event's kind: its data's `kind` when it names one (`{kind: "text"}`), else its JSON type. */
function customKindOf(data: unknown): string {
	const kind = fieldsOf(data).kind;
	if (typeof kind === "string") return kind;
	return Array.isArray(data) ? "array" : data === null ? "null" : typeof data;
}

const customTextOf = (data: unknown): string => {
	const text = fieldsOf(data).text;
	return typeof text === "string" ? text : "";
};

/** Consecutive custom records of one node and one kind: one row (large-state#D6). */
function customRunsOf(calls: CallRecord[]): CallRecord[][] {
	const runs: CallRecord[][] = [];
	for (const call of calls) {
		const last = runs.at(-1);
		const head = last?.[0];
		const joins =
			head !== undefined &&
			call.kind === "custom" &&
			head.kind === "custom" &&
			head.node === call.node &&
			head.step === call.step &&
			head.path.join("/") === call.path.join("/") &&
			customKindOf(head.response) === customKindOf(call.response);
		if (last && joins) last.push(call);
		else runs.push([call]);
	}
	return runs;
}

/** A folded custom row: the first event's row, its text joined (`{kind: "text"}`) or its kind × count. */
function customRowOf(
	run: CallsRun & { startedAt: string },
	events: CallRecord[],
): CallRow {
	const [first] = events as [CallRecord, ...CallRecord[]];
	const row = rowOf(run, first);
	const kind = customKindOf(first.response);
	const lastEvent = events.at(-1);
	const preview =
		kind === "text"
			? cut(
					events.map((event) => customTextOf(event.response)).join(""),
					PREVIEW_CHARS,
				)
			: `${kind} × ${events.length}`;
	return {
		...row,
		customKind: kind,
		events: events.length,
		preview,
		...(first.sentMs !== undefined && lastEvent?.endedMs !== undefined
			? { tookMs: lastEvent.endedMs - first.sentMs }
			: {}),
	};
}

/** A run's rows in run order, consecutive custom events folded (large-state#D6). */
export function rowsOf(
	run: CallsRun & { startedAt: string },
	reads: ReadCall[],
	facts?: RunFacts,
): CallRow[] {
	const readBySeq = new Map(reads.map((read) => [read.record.seq, read]));
	return customRunsOf(reads.map((read) => read.record)).map((events) => {
		const [first] = events as [CallRecord, ...CallRecord[]];
		return first.kind === "custom" && events.length > 1
			? customRowOf(run, events)
			: rowOf(run, first, facts, readBySeq.get(first.seq));
	});
}

/** Where a run's calls come from (calls#D18), decided here only: the CLI's words and the page's read it. */
export function callsFromOf(run: {
	byBench: boolean;
	startedBy?: string;
	status: string;
	threadStatus?: string;
}): CallsFrom {
	// a hook's run is captured as it goes, like a run the bench follows: never "from the run's state"
	if (run.byBench || isHookRun(run)) return "stream";
	if (run.status === "running" || run.status === "pending") return "pending";
	return run.threadStatus === "gone" ? "no-state" : "state";
}
