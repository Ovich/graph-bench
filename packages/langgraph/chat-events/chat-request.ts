// A chat model call's request rebuilt as LangChain's Anthropic integration sends it (call labs plan §3, D11, D34;
// the rules read in #1119): LangChain's messages in, the Messages API's body out. System parts go to `system`, human
// to `user` (a string kept a string), AI to `assistant` with its `tool_use` parts, tool messages to `tool_result`
// parts in a `user` turn (`is_error` from the message's `status`: always on Python, only on an error on JS), thinking
// blocks with their `signature`, adjacent turns of one role merged, streamed `tool_use` pieces joined, `null`
// parameters dropped, every `cache_control` kept where the part carried it. The body is serialized once, compact,
// keys in the API's order, each block's span recorded so a lab can splice a changed block back (D12, D14).
import type { Message, Part } from "./index";

export type ChatParams = {
	model: string;
	maxTokens: number | null;
	temperature: number | null;
};

export type ChatLanguage = "js" | "python";

/**
 * One block of the body: where it sits, and the UTF-8 byte range [start, end) of what its file holds. A text part
 * (and a string content) spans the JSON string literal of its text, quotes included; any other part, the whole block.
 */
export type Span = {
	address: string;
	role: "system" | "user" | "assistant";
	type: string;
	start: number;
	end: number;
	wasString: boolean;
};

export type RebuiltRequest = { body: string; spans: Span[] };

type Fields = Record<string, unknown>;
type Block = Fields;
type Turn = { role: "user" | "assistant"; content: string | Block[] };

const isFields = (value: unknown): value is Fields =>
	typeof value === "object" && value !== null && !Array.isArray(value);
const fieldsOf = (value: unknown): Fields => (isFields(value) ? value : {});

/** The `lc: 1` constructor form's fields and class name, or the plain dict as it is. */
function plainOf(serialized: unknown): { kind: string; fields: Fields } {
	const fields = fieldsOf(serialized);
	if (fields.lc === 1 && Array.isArray(fields.id)) {
		return {
			kind: String(fields.id[fields.id.length - 1] ?? ""),
			fields: fieldsOf(fields.kwargs),
		};
	}
	const kind = fields.type ?? fields.role;
	return { kind: typeof kind === "string" ? kind : "", fields };
}

const KIND_ROLE: Record<string, "system" | "user" | "assistant" | "tool"> = {
	system: "system",
	SystemMessage: "system",
	human: "user",
	user: "user",
	HumanMessage: "user",
	ai: "assistant",
	assistant: "assistant",
	AIMessage: "assistant",
	AIMessageChunk: "assistant",
	tool: "tool",
	ToolMessage: "tool",
};

// The API's own key order per block type; any key not listed follows in the order it came.
const KEY_ORDER: Record<string, string[]> = {
	text: ["type", "text", "citations", "cache_control"],
	tool_use: ["type", "id", "name", "input", "caller", "cache_control"],
	tool_result: ["type", "tool_use_id", "content", "is_error", "cache_control"],
	thinking: ["type", "thinking", "signature"],
	redacted_thinking: ["type", "data"],
};
// LangChain's own bookkeeping on a block, never sent.
const LANGCHAIN_ONLY = new Set([
	"index",
	"partial_json",
	"toolset_name",
	"id_",
]);

function ordered(block: Fields): Block {
	const type = typeof block.type === "string" ? block.type : "";
	const order = KEY_ORDER[type] ?? ["type"];
	const keys = [
		...order.filter((key) => key in block),
		...Object.keys(block).filter((key) => !order.includes(key)),
	];
	const out: Block = {};
	for (const key of keys) {
		const value = block[key];
		if (value !== null && value !== undefined && !LANGCHAIN_ONLY.has(key))
			out[key] = value;
	}
	return out;
}

function parsedInput(value: unknown): unknown {
	if (typeof value !== "string") return value;
	try {
		return JSON.parse(value);
	} catch {
		return value;
	}
}

/** A streamed `tool_use`'s input: JS keeps the joined JSON as a string, Python as `partial_json` beside `{}`. */
function toolUseOf(block: Fields, argsById: Map<string, unknown>): Block {
	const id = typeof block.id === "string" ? block.id : undefined;
	const streamed =
		typeof block.partial_json === "string" && block.partial_json !== ""
			? parsedInput(block.partial_json)
			: parsedInput(block.input);
	const input = id && argsById.has(id) ? argsById.get(id) : streamed;
	return ordered({ ...block, input: input ?? {} });
}

function blockOf(raw: unknown, argsById: Map<string, unknown>): Block {
	if (typeof raw === "string") return { type: "text", text: raw };
	const block = fieldsOf(raw);
	if (block.type === "tool_use") return toolUseOf(block, argsById);
	if (block.type === "tool_result")
		return ordered({ ...block, content: contentOf(block.content) });
	return ordered(block);
}

function contentOf(content: unknown): string | Block[] {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return [];
	return content.map((raw) => blockOf(raw, new Map()));
}

function blocksOf(content: unknown, argsById: Map<string, unknown>): Block[] {
	if (typeof content === "string")
		return content === "" ? [] : [{ type: "text", text: content }];
	return Array.isArray(content)
		? content.map((raw) => blockOf(raw, argsById))
		: [];
}

type ToolCall = { id: string; name: string; args: unknown };

function toolCallsOf(fields: Fields): ToolCall[] {
	if (!Array.isArray(fields.tool_calls)) return [];
	return fields.tool_calls.map((call) => {
		const toolCall = fieldsOf(call);
		return {
			id: String(toolCall.id ?? ""),
			name: String(toolCall.name ?? "?"),
			args: toolCall.args ?? {},
		};
	});
}

/** An AI message: its content's blocks, its tool calls' args filling their `tool_use`, a call the content lacks added. */
function assistantTurnOf(fields: Fields): Turn {
	const calls = toolCallsOf(fields);
	const argsById = new Map(calls.map((call) => [call.id, call.args]));
	if (typeof fields.content === "string" && calls.length === 0)
		return { role: "assistant", content: fields.content };
	const blocks = blocksOf(fields.content, argsById);
	const present = new Set(blocks.map((block) => block.id));
	const added = calls
		.filter((call) => !present.has(call.id))
		.map((call) =>
			ordered({
				type: "tool_use",
				id: call.id,
				name: call.name,
				input: call.args,
			}),
		);
	return { role: "assistant", content: [...blocks, ...added] };
}

function toolTurnOf(fields: Fields, language: ChatLanguage): Turn {
	const failed = fields.status === "error";
	const result: Fields = {
		type: "tool_result",
		tool_use_id: fields.tool_call_id,
		content: contentOf(fields.content),
	};
	if (language === "python" || failed) result.is_error = failed;
	return { role: "user", content: [ordered(result)] };
}

const asBlocks = (content: string | Block[]): Block[] =>
	typeof content === "string" ? [{ type: "text", text: content }] : content;

/** Adjacent turns of one role become one, their contents joined as blocks. */
function merged(turns: Turn[]): Turn[] {
	const out: Turn[] = [];
	for (const turn of turns) {
		const last = out.at(-1);
		if (last && last.role === turn.role)
			last.content = [...asBlocks(last.content), ...asBlocks(turn.content)];
		else out.push({ ...turn });
	}
	return out;
}

type Shaped = { system: string | Block[] | null; turns: Turn[] };

function shapedFromRaw(rawMessages: unknown[], language: ChatLanguage): Shaped {
	let system: string | Block[] | null = null;
	const turns: Turn[] = [];
	for (const raw of rawMessages) {
		const { kind, fields } = plainOf(raw);
		const role = KIND_ROLE[kind] ?? "user";
		if (role === "system") {
			const content = contentOf(fields.content);
			system =
				system === null ? content : [...asBlocks(system), ...asBlocks(content)];
		} else if (role === "assistant") turns.push(assistantTurnOf(fields));
		else if (role === "tool") turns.push(toolTurnOf(fields, language));
		else turns.push({ role: "user", content: contentOf(fields.content) });
	}
	return { system, turns: merged(turns) };
}

// ---- the decoded messages (a call recorded before raw input was kept, D34) ----

function blockOfPart(part: Part): Block {
	const marker =
		part.cacheControl === undefined ? {} : { cache_control: part.cacheControl };
	switch (part.type) {
		case "text":
			return ordered({ type: "text", text: part.text, ...marker });
		case "thinking":
			return ordered({ type: "thinking", thinking: part.text, ...marker });
		case "tool_use":
			return ordered({
				type: "tool_use",
				id: part.id,
				name: part.name,
				input: part.input ?? {},
				...marker,
			});
		case "tool_result":
			return ordered({
				type: "tool_result",
				tool_use_id: part.toolUseId,
				content: contentOf(part.content),
				...marker,
			});
		case "json":
			return ordered({ ...fieldsOf(part.value), ...marker });
	}
}

function shapedFromDecoded(messages: Message[]): Shaped {
	let system: Block[] | null = null;
	const turns: Turn[] = [];
	for (const message of messages) {
		const blocks = message.parts.map(blockOfPart);
		if (message.role === "system") system = [...(system ?? []), ...blocks];
		else
			turns.push({
				role: message.role === "assistant" ? "assistant" : "user",
				content: blocks,
			});
	}
	return { system, turns: merged(turns) };
}

// ---- the body, serialized once, with each block's span ----

/** Writes JSON piece by piece, counting UTF-8 bytes, so a block's range is known as it is written. */
class BodyWriter {
	private pieces: string[] = [];
	bytes = 0;
	write(text: string): void {
		this.pieces.push(text);
		this.bytes += Buffer.byteLength(text, "utf8");
	}
	spanOf(text: string): { start: number; end: number } {
		const start = this.bytes;
		this.write(text);
		return { start, end: this.bytes };
	}
	toString(): string {
		return this.pieces.join("");
	}
}

/** A block's span: a text block's text literal (cache_control outside it), any other block whole. */
function writeBlock(
	writer: BodyWriter,
	block: Block,
	where: Omit<Span, "start" | "end" | "type" | "wasString">,
	spans: Span[],
): void {
	const type = String(block.type ?? "");
	if (type !== "text") {
		const range = writer.spanOf(JSON.stringify(block));
		spans.push({ ...where, type, ...range, wasString: false });
		return;
	}
	const { text, ...rest } = block;
	const keys = Object.keys(block);
	writer.write("{");
	keys.forEach((key, index) => {
		if (index > 0) writer.write(",");
		writer.write(`${JSON.stringify(key)}:`);
		if (key === "text") {
			const range = writer.spanOf(JSON.stringify(text));
			spans.push({ ...where, type, ...range, wasString: false });
		} else writer.write(JSON.stringify(rest[key]));
	});
	writer.write("}");
}

function writeContent(
	writer: BodyWriter,
	content: string | Block[],
	address: string,
	role: Span["role"],
	spans: Span[],
): void {
	if (typeof content === "string") {
		const range = writer.spanOf(JSON.stringify(content));
		spans.push({
			address: `${address}[0]`,
			role,
			type: "text",
			...range,
			wasString: true,
		});
		return;
	}
	writer.write("[");
	content.forEach((block, index) => {
		if (index > 0) writer.write(",");
		writeBlock(writer, block, { address: `${address}[${index}]`, role }, spans);
	});
	writer.write("]");
}

function bodyOf(shaped: Shaped, params: ChatParams): RebuiltRequest {
	const writer = new BodyWriter();
	const spans: Span[] = [];
	writer.write(`{"model":${JSON.stringify(params.model)}`);
	if (params.maxTokens !== null)
		writer.write(`,"max_tokens":${JSON.stringify(params.maxTokens)}`);
	if (shaped.system !== null) {
		writer.write(`,"system":`);
		writeContent(writer, shaped.system, "system", "system", spans);
	}
	writer.write(`,"messages":[`);
	shaped.turns.forEach((turn, index) => {
		if (index > 0) writer.write(",");
		writer.write(`{"role":${JSON.stringify(turn.role)},"content":`);
		writeContent(
			writer,
			turn.content,
			`messages[${index}].content`,
			turn.role,
			spans,
		);
		writer.write("}");
	});
	writer.write("]");
	if (params.temperature !== null)
		writer.write(`,"temperature":${JSON.stringify(params.temperature)}`);
	writer.write("}");
	return { body: writer.toString(), spans };
}

/** The body LangChain's Anthropic integration sends for these raw input messages (an `on_chat_model_start`'s, D34). */
function anthropicBodyOf(
	rawMessages: unknown[],
	params: ChatParams,
	language: ChatLanguage,
): RebuiltRequest {
	return bodyOf(shapedFromRaw(rawMessages, language), params);
}

/**
 * The body rebuilt from decoded messages, for a call recorded before its raw input was kept (D34). It loses what the
 * decoding dropped: string contents come back as lists, thinking blocks without their signature, a tool result's
 * `is_error` and a `tool_use`'s `caller` are gone.
 */
function anthropicBodyOfDecoded(
	messages: Message[],
	params: ChatParams,
	_language: ChatLanguage,
): RebuiltRequest {
	return bodyOf(shapedFromDecoded(messages), params);
}

export const ChatRequest = { anthropicBodyOf, anthropicBodyOfDecoded };
