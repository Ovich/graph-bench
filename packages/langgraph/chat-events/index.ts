// LangChain's chat model and tool events, and its serialized messages, decoded in LangChain's words (calls plan §3
// *chat-events*, D9): an `events`-mode part becomes a chat model's or a tool's start, chunk or end; a list of
// serialized messages (the `lc: 1` constructor form and the plain dict form) becomes roles and typed parts.
// Read against @langchain/core 1.5.2 (@langchain/anthropic 1.6.7) on the JS server and langchain-core 1.9.0
// (langchain-anthropic 1.8.0) on the Python server, as their start events report them.

import { ChatReply } from "./chat-reply";

export type Placement = { node: string; checkpointNs: string; step: number };

export type Part = (
	| { type: "text"; text: string }
	| { type: "thinking"; text: string }
	| { type: "tool_use"; name: string; input: unknown; id?: string }
	| { type: "tool_result"; content: unknown; toolUseId?: string }
	| { type: "json"; value: unknown }
) & { cacheControl?: unknown };

export type Role = "system" | "user" | "assistant" | "tool";

export type Message = { role: Role; parts: Part[]; toolCallId?: string };

export type ChunkBlock = "text" | "thinking" | "tool_use";

export type ChatEvent =
	| {
			kind: "chat-model-start";
			lcRunId: string;
			at: Placement;
			model: string | null;
			provider: string | null;
			maxTokens: number | null;
			temperature: number | null;
			messages: Message[];
			/** The start's `input.messages` (its first list) as received, undecoded (call-labs#D34): a lab rebuilds from it. */
			rawMessages: unknown[];
			/**
			 * The ids the thread's state may give this call's AI message when LangChain names it from the run (Python:
			 * `lc_run--<run id>` streamed, `lc_run--<run id>-0` not); none when the provider's id is kept (JS: `msg_…`,
			 * known from a chunk or the end).
			 */
			stateMessageIds: string[];
			/** The call's own labels: its run name and tags when the code set them (e.g. `section-review.rewrite`). */
			labels: string[];
	  }
	| {
			kind: "chat-model-chunk";
			lcRunId: string;
			/** The answer's message id when the chunk carries it (JS's first chunk: `msg_…`). */
			messageId: string | null;
			blocks: ChunkBlock[];
			/** The chunk's content blocks as streamed (each with its content-block `index`), for the reply's assembly. */
			content: unknown[];
			/** The chunk's `tool_call_chunks`, a tool input's other source (Python). */
			toolCallChunks: unknown[];
	  }
	| {
			kind: "chat-model-end";
			lcRunId: string;
			/** The AI message's id, as the thread's state keeps it too (`msg_…` on JS, `lc_run--…` on Python). */
			messageId: string | null;
			output: Message;
			stopReason: string | null;
			usage: unknown;
			responseUsage: unknown;
	  }
	| {
			kind: "tool-start";
			lcRunId: string;
			at: Placement;
			name: string;
			input: unknown;
	  }
	| { kind: "tool-end"; lcRunId: string; output: unknown };

/** An AI message a thread's state keeps (no request, no timing: the state has none). */
export type AiMessage = {
	id: string | null;
	message: Message;
	model: string | null;
	stopReason: string | null;
	usage: unknown;
	responseUsage: unknown;
};

type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields =>
	typeof value === "object" && value !== null && !Array.isArray(value);
const fieldsOf = (value: unknown): Fields => (isFields(value) ? value : {});
const textOr = (value: unknown, otherwise: string): string =>
	typeof value === "string" ? value : otherwise;
const textOrNull = (value: unknown): string | null =>
	typeof value === "string" ? value : null;
const numberOrNull = (value: unknown): number | null =>
	typeof value === "number" ? value : null;

function placementOf(metadata: Fields): Placement {
	return {
		node: textOr(metadata.langgraph_node, "—"),
		checkpointNs: textOr(metadata.langgraph_checkpoint_ns, ""),
		step:
			typeof metadata.langgraph_step === "number" ? metadata.langgraph_step : 0,
	};
}

// ---- serialized messages ----

/** The `lc: 1` constructor form's fields and class name, or the plain dict as it is. */
function plainOf(serialized: unknown): { kind: string; fields: Fields } {
	const fields = fieldsOf(serialized);
	if (fields.lc === 1 && Array.isArray(fields.id)) {
		const className = String(fields.id[fields.id.length - 1] ?? "");
		return { kind: className, fields: fieldsOf(fields.kwargs) };
	}
	return { kind: textOr(fields.type, textOr(fields.role, "")), fields };
}

const ROLE_BY_KIND: Record<string, Role> = {
	system: "system",
	SystemMessage: "system",
	SystemMessageChunk: "system",
	human: "user",
	user: "user",
	HumanMessage: "user",
	HumanMessageChunk: "user",
	ai: "assistant",
	assistant: "assistant",
	AIMessage: "assistant",
	AIMessageChunk: "assistant",
	tool: "tool",
	ToolMessage: "tool",
	ToolMessageChunk: "tool",
};

function withCacheControl(part: Part, block: Fields): Part {
	return block.cache_control === undefined
		? part
		: { ...part, cacheControl: block.cache_control };
}

function partOf(block: unknown): Part {
	if (typeof block === "string") return { type: "text", text: block };
	const fields = fieldsOf(block);
	switch (fields.type) {
		case "text":
			return withCacheControl(
				{ type: "text", text: textOr(fields.text, "") },
				fields,
			);
		case "thinking":
			return withCacheControl(
				{
					type: "thinking",
					text: textOr(fields.thinking, textOr(fields.text, "")),
				},
				fields,
			);
		case "tool_use":
			return withCacheControl(
				{
					type: "tool_use",
					name: textOr(fields.name, "?"),
					input: fields.input,
					...(typeof fields.id === "string" ? { id: fields.id } : {}),
				},
				fields,
			);
		case "tool_result":
			return withCacheControl(
				{
					type: "tool_result",
					content: fields.content,
					...(typeof fields.tool_use_id === "string"
						? { toolUseId: fields.tool_use_id }
						: {}),
				},
				fields,
			);
		default:
			return withCacheControl({ type: "json", value: block }, fields);
	}
}

function contentPartsOf(content: unknown): Part[] {
	if (typeof content === "string")
		return content === "" ? [] : [{ type: "text", text: content }];
	if (Array.isArray(content)) return content.map(partOf);
	return content === undefined || content === null
		? []
		: [{ type: "json", value: content }];
}

/** An AI message's tool calls as `tool_use` parts after its text; a content `tool_use` part the calls repeat is dropped. */
function toolCallPartsOf(fields: Fields): Part[] {
	if (!Array.isArray(fields.tool_calls)) return [];
	return fields.tool_calls.map((call) => {
		const toolCall = fieldsOf(call);
		return {
			type: "tool_use",
			name: textOr(toolCall.name, "?"),
			input: toolCall.args,
			...(typeof toolCall.id === "string" ? { id: toolCall.id } : {}),
		};
	});
}

function messageOf(serialized: unknown): Message {
	const { kind, fields } = plainOf(serialized);
	const role = ROLE_BY_KIND[kind] ?? "user";
	const parts = contentPartsOf(fields.content);
	if (role === "tool") {
		const toolCallId = textOrNull(fields.tool_call_id);
		return {
			role,
			parts: [
				{
					type: "tool_result",
					content: fields.content,
					...(toolCallId ? { toolUseId: toolCallId } : {}),
				},
			],
			...(toolCallId ? { toolCallId } : {}),
		};
	}
	if (role !== "assistant") return { role, parts };
	const calls = toolCallPartsOf(fields);
	if (calls.length === 0) return { role, parts };
	return {
		role,
		parts: [...parts.filter((part) => part.type !== "tool_use"), ...calls],
	};
}

function messagesOf(serialized: unknown[]): Message[] {
	return serialized.map(messageOf);
}

/** An AI message with its content assembled as the API gave it (large-state#D5). */
function assembledAiOf(fields: Fields): Fields {
	return {
		...fields,
		content: ChatReply.assemble(fields.content, fields.tool_call_chunks),
	};
}

function aiOf(stateMessages: unknown[]): AiMessage[] {
	return stateMessages.flatMap((serialized) => {
		const plain = plainOf(serialized);
		if (ROLE_BY_KIND[plain.kind] !== "assistant") return [];
		const fields = assembledAiOf(plain.fields);
		const response = fieldsOf(fields.response_metadata);
		return [
			{
				id: textOrNull(fields.id),
				message: messageOf({ ...fields, type: "ai" }),
				model: textOrNull(response.model_name) ?? textOrNull(response.model),
				stopReason: stopReasonOf(fields),
				usage: fields.usage_metadata ?? null,
				responseUsage: response.usage ?? null,
			},
		];
	});
}

export const ChatMessages = { of: messagesOf, aiOf };

// ---- events ----

function stopReasonOf(output: Fields): string | null {
	return (
		textOrNull(fieldsOf(output.response_metadata).stop_reason) ??
		textOrNull(fieldsOf(output.additional_kwargs).stop_reason)
	);
}

function chunkBlockOf(block: unknown): ChunkBlock | null {
	if (typeof block === "string") return block === "" ? null : "text";
	switch (fieldsOf(block).type) {
		case "text":
		case "text_delta":
			return "text";
		case "thinking":
		case "thinking_delta":
			return "thinking";
		case "tool_use":
		case "input_json_delta":
			return "tool_use";
		default:
			return null;
	}
}

function chunkBlocksOf(chunk: Fields): ChunkBlock[] {
	const content = Array.isArray(chunk.content)
		? chunk.content
		: [chunk.content];
	const blocks = content.flatMap((block) => chunkBlockOf(block) ?? []);
	const toolChunks =
		Array.isArray(chunk.tool_call_chunks) && chunk.tool_call_chunks.length > 0;
	return toolChunks && !blocks.includes("tool_use")
		? [...blocks, "tool_use"]
		: blocks;
}

/** The first list of a start's `input.messages` batch (one prompt per call through a graph). */
function startMessagesOf(input: Fields): Message[] {
	return messagesOf(rawStartMessagesOf(input));
}

function rawStartMessagesOf(input: Fields): unknown[] {
	const batch = Array.isArray(input.messages) ? input.messages : [];
	return Array.isArray(batch[0]) ? batch[0] : batch;
}

/**
 * LangChain's own names a call carries by default, no label the code gave: a run is named `runName ?? llm.id.at(-1)`,
 * the model's class name (`ChatAnthropic`, `CachedChatAnthropic`, `RunnableSequence`), so a one-word PascalCase name
 * holding a provider's or LangChain's word is a class's (FIX10 NEW-13).
 */
const DEFAULT_NAME =
	/^(?=[A-Z])[A-Za-z0-9]*(Chat|Runnable|Fake|Anthropic|OpenAI|Ollama|Bedrock|Gemini|VertexAI|Mistral|Groq|Cohere)[A-Za-z0-9]*$/;
/** Tags LangChain and LangGraph add themselves; `map:key:<key>` a RunnableMap's child (C3-7). */
const INTERNAL_TAG = /^(seq:|langsmith:|graph:step:|langgraph:|map:key:|__)/;

const trimmedText = (value: unknown): string | undefined =>
	typeof value === "string" && value.trim() ? value.trim() : undefined;

/**
 * A model call's labels, in this order: the run name the code gave it (`withConfig({ runName })`, a class's name left
 * out), its metadata's `label`, then its tags (LangChain's own left out). Read from the chat model's start: the stream's
 * `on_chat_model_start` and the capture hooks' start line share the rule (FIX10 NEW-13).
 */
export function callLabelsOf(
	name: unknown,
	tags: unknown,
	metadata?: unknown,
): string[] {
	const named = trimmedText(name);
	const labelled = trimmedText(
		(metadata as { label?: unknown } | null | undefined)?.label,
	);
	const tagged = Array.isArray(tags)
		? tags.flatMap((tag) => {
				const text = trimmedText(tag);
				return text && !INTERNAL_TAG.test(text) ? [text] : [];
			})
		: [];
	return [
		...new Set([
			...(named && !DEFAULT_NAME.test(named) ? [named] : []),
			...(labelled ? [labelled] : []),
			...tagged,
		]),
	].slice(0, 8);
}

function eventOf(part: { event: string; data: unknown }): ChatEvent | null {
	if (part.event !== "events") return null;
	const event = fieldsOf(part.data);
	const lcRunId = textOrNull(event.run_id);
	if (lcRunId === null) return null;
	const metadata = fieldsOf(event.metadata);
	const data = fieldsOf(event.data);
	switch (event.event) {
		case "on_chat_model_start":
			return {
				kind: "chat-model-start",
				lcRunId,
				at: placementOf(metadata),
				model: textOrNull(metadata.ls_model_name),
				provider: textOrNull(metadata.ls_provider),
				maxTokens: numberOrNull(metadata.ls_max_tokens),
				temperature: numberOrNull(metadata.ls_temperature),
				messages: startMessagesOf(fieldsOf(data.input)),
				rawMessages: rawStartMessagesOf(fieldsOf(data.input)),
				stateMessageIds:
					"lc_versions" in metadata
						? [`lc_run--${lcRunId}`, `lc_run--${lcRunId}-0`]
						: [],
				labels: callLabelsOf(event.name, event.tags, metadata),
			};
		case "on_chat_model_stream":
			return {
				kind: "chat-model-chunk",
				lcRunId,
				messageId: textOrNull(fieldsOf(data.chunk).id),
				blocks: chunkBlocksOf(fieldsOf(data.chunk)),
				content: contentListOf(fieldsOf(data.chunk).content),
				toolCallChunks: listOf(fieldsOf(data.chunk).tool_call_chunks),
			};
		case "on_chat_model_end": {
			const output = fieldsOf(data.output);
			return {
				kind: "chat-model-end",
				lcRunId,
				messageId: textOrNull(output.id),
				output: messageOf({ ...assembledAiOf(output), type: "ai" }),
				stopReason: stopReasonOf(output),
				usage: output.usage_metadata ?? null,
				responseUsage: fieldsOf(output.response_metadata).usage ?? null,
			};
		}
		case "on_tool_start":
			return {
				kind: "tool-start",
				lcRunId,
				at: placementOf(metadata),
				name: textOr(event.name, "?"),
				input: data.input,
			};
		case "on_tool_end":
			return { kind: "tool-end", lcRunId, output: toolOutputOf(data.output) };
		default:
			return null;
	}
}

/** A tool's output: a ToolMessage's content when the tool returned one, else the value as given. */
function toolOutputOf(output: unknown): unknown {
	const { kind, fields } = plainOf(output);
	return ROLE_BY_KIND[kind] === "tool" ? fields.content : output;
}

export const ChatEvents = { of: eventOf };

const listOf = (value: unknown): unknown[] =>
	Array.isArray(value) ? value : [];
const contentListOf = (content: unknown): unknown[] =>
	Array.isArray(content) ? content : content ? [content] : [];

/**
 * A reply's parts (large-state#D5, #D16): `fromStream` the chunks' content and tool_call_chunks assembled per index,
 * `reassembled` a reply stored before D5 assembled again when read.
 */
export const ChatReplies = {
	fromStream: (content: unknown[], toolCallChunks: unknown[]): Part[] =>
		ChatReply.assemble(content, toolCallChunks).map(partOf),
	reassembled: (parts: Part[]): Part[] =>
		ChatReply.reassembledBlocks(parts).map(partOf),
};

export {
	type ChatLanguage,
	type ChatParams,
	ChatRequest,
	type RebuiltRequest,
	type Span,
} from "./chat-request";
export { ChatUsage, type Usage, type UsageSplit } from "./chat-usage";
