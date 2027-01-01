// A captured call's request as sent (capture-hook#D8, US3): the body's bytes read back as the stream's own words (messages
// of typed parts, each with its real `cache_control`), plus what the stream never carries: tools, tool_choice, thinking,
// effort and the other top-level keys.
import type { CallParameters } from "@graph-bench/contracts";
import type { Message, Part } from "@graph-bench/langgraph";
import { type Fields, isFields } from "../../lib/json-fields";
import type { CapturedCallRecord } from "../../records/reader";

/** The request's keys that become parts of the call's view; every other key is a parameter shown as sent. */
const KEYS_SHOWN_ELSEWHERE = new Set([
	"model",
	"max_tokens",
	"temperature",
	"system",
	"messages",
	"tools",
	"tool_choice",
	"thinking",
	"output_config",
]);

export interface CapturedRequest {
	model?: string;
	maxTokens?: number;
	temperature?: number;
	/** The system blocks as one system message, then every message in the order sent. */
	messages: Message[];
	/** The tools' definitions as sent. */
	tools?: unknown[];
	/** `output_config.format` as sent: the form the answer must have. */
	format?: unknown;
	/** The request's own `cache_control`: the API marks its last block. */
	cacheControl?: unknown;
	parameters: Pick<
		CallParameters,
		"toolChoice" | "thinking" | "effort" | "otherParams"
	>;
}

export function partOfBlock(block: unknown): Part {
	if (!isFields(block)) return { type: "json", value: block };
	const marker =
		block.cache_control === undefined
			? {}
			: { cacheControl: block.cache_control };
	switch (block.type) {
		case "text":
			return { type: "text", text: String(block.text ?? ""), ...marker };
		case "thinking":
			return {
				type: "thinking",
				text: String(block.thinking ?? ""),
				...marker,
			};
		case "tool_use":
			return {
				type: "tool_use",
				name: String(block.name ?? ""),
				input: block.input,
				...(typeof block.id === "string" ? { id: block.id } : {}),
				...marker,
			};
		case "tool_result":
			return {
				type: "tool_result",
				content: block.content,
				...(typeof block.tool_use_id === "string"
					? { toolUseId: block.tool_use_id }
					: {}),
				...marker,
			};
		default:
			return { type: "json", value: block, ...marker };
	}
}

/** What a message's content is made of, a text alone as one. */
export const partsOf = (content: unknown): Part[] =>
	typeof content === "string"
		? [{ type: "text", text: content }]
		: Array.isArray(content)
			? content.map(partOfBlock)
			: [];

/** The request's body parsed, or undefined when the hook caught none (a streamed request body it could not read). */
function parsedBody(call: CapturedCallRecord): Fields | undefined {
	if (!call.requestBody) return undefined;
	try {
		const parsed = JSON.parse(new TextDecoder().decode(call.requestBody));
		return isFields(parsed) ? parsed : undefined;
	} catch {
		return undefined;
	}
}

export function capturedRequestOf(
	call: CapturedCallRecord,
): CapturedRequest | undefined {
	const body = parsedBody(call);
	if (!body) return undefined;
	const system: Message[] =
		body.system === undefined
			? []
			: [{ role: "system", parts: partsOf(body.system) }];
	const turns = (Array.isArray(body.messages) ? body.messages : []).flatMap(
		(message): Message[] =>
			isFields(message)
				? [
						{
							role: message.role === "assistant" ? "assistant" : "user",
							parts: partsOf(message.content),
						},
					]
				: [],
	);
	const other = Object.fromEntries(
		Object.entries(body).filter(([key]) => !KEYS_SHOWN_ELSEWHERE.has(key)),
	);
	const { effort, format } = isFields(body.output_config)
		? body.output_config
		: {};
	return {
		...(typeof body.model === "string" ? { model: body.model } : {}),
		...(typeof body.max_tokens === "number"
			? { maxTokens: body.max_tokens }
			: {}),
		...(typeof body.temperature === "number"
			? { temperature: body.temperature }
			: {}),
		messages: [...system, ...turns],
		...(Array.isArray(body.tools) ? { tools: body.tools } : {}),
		...(format === undefined ? {} : { format }),
		...(body.cache_control === undefined
			? {}
			: { cacheControl: body.cache_control }),
		parameters: {
			...(body.tool_choice === undefined
				? {}
				: { toolChoice: body.tool_choice }),
			...(body.thinking === undefined ? {} : { thinking: body.thinking }),
			...(typeof effort === "string" ? { effort } : {}),
			...(Object.keys(other).length ? { otherParams: other } : {}),
		},
	};
}
