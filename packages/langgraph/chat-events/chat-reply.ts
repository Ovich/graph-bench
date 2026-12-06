// A model's reply as the Messages API gives it, assembled from what LangChain streams (large-state#D5, #D16): blocks
// joined by their content-block `index`, text joined, a tool's input joined from its `input_json_delta`s (JS's `input`,
// Python's `partial_json`) or its `tool_call_chunks[].args` and parsed once, thinking kept only when some arrived. A
// stream event is never a block of its own. A reply already stored as parts is re-assembled the same way when read.

import type { Part } from "./index";

type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields =>
	typeof value === "object" && value !== null && !Array.isArray(value);
const fieldsOf = (value: unknown): Fields => (isFields(value) ? value : {});
const textOf = (value: unknown): string =>
	typeof value === "string" ? value : "";

/** One content block being assembled, under its index (or its place, when the stream gave none). */
interface Assembling {
	kind: "text" | "thinking" | "tool_use" | "as-given";
	text: string;
	signature: string;
	inputJson: string;
	input: unknown;
	id?: string;
	name?: string;
	asGiven?: unknown;
}

/** What one streamed block adds: its kind, whether it opens a block of its own, and its pieces. */
type Piece =
	| { kind: "text"; text: string }
	| { kind: "thinking"; text: string; signature: string }
	| {
			kind: "tool_use";
			opens: boolean;
			json: string;
			input?: unknown;
			id?: string;
			name?: string;
	  }
	| { kind: "as-given"; block: unknown };

function pieceOf(block: unknown): Piece | null {
	if (typeof block === "string")
		return block === "" ? null : { kind: "text", text: block };
	const fields = fieldsOf(block);
	switch (fields.type) {
		case "text":
		case "text_delta":
			return { kind: "text", text: textOf(fields.text) };
		case "thinking":
		case "thinking_delta":
			return {
				kind: "thinking",
				text: textOf(fields.thinking) || textOf(fields.text),
				signature: textOf(fields.signature),
			};
		case "signature_delta":
			return {
				kind: "thinking",
				text: "",
				signature: textOf(fields.signature),
			};
		case "tool_use":
			return {
				kind: "tool_use",
				opens: true,
				json: textOf(fields.input) + textOf(fields.partial_json),
				...(isFields(fields.input) ? { input: fields.input } : {}),
				...(typeof fields.id === "string" ? { id: fields.id } : {}),
				...(typeof fields.name === "string" ? { name: fields.name } : {}),
			};
		case "input_json_delta":
			return {
				kind: "tool_use",
				opens: false,
				json: textOf(fields.input) + textOf(fields.partial_json),
			};
		default:
			return { kind: "as-given", block };
	}
}

const emptyBlock = (kind: Assembling["kind"]): Assembling => ({
	kind,
	text: "",
	signature: "",
	inputJson: "",
	input: undefined,
});

/**
 * The slot a piece joins: its index's when the stream numbered it; else the last block when the piece continues it (a
 * delta, or text and thinking repeated whole without an index), else a new one.
 */
function slotFor(
	slots: Map<string, Assembling>,
	order: string[],
	index: unknown,
	piece: Piece,
): Assembling {
	const opensOwn =
		piece.kind === "as-given" || (piece.kind === "tool_use" && piece.opens);
	const lastKey = order.at(-1);
	const last = lastKey === undefined ? undefined : slots.get(lastKey);
	let key: string;
	if (typeof index === "number") key = `i${index}`;
	else if (!opensOwn && last && last.kind === piece.kind && lastKey)
		key = lastKey;
	else key = `p${order.length}`;
	const held = slots.get(key);
	if (held) return held;
	const made = emptyBlock(piece.kind);
	slots.set(key, made);
	order.push(key);
	return made;
}

function add(slot: Assembling, piece: Piece): void {
	switch (piece.kind) {
		case "text":
			slot.text += piece.text;
			return;
		case "thinking":
			slot.text += piece.text;
			slot.signature += piece.signature;
			return;
		case "tool_use":
			slot.inputJson += piece.json;
			if (
				piece.input !== undefined &&
				Object.keys(piece.input as Fields).length
			)
				slot.input = piece.input;
			if (piece.id) slot.id = piece.id;
			if (piece.name) slot.name = piece.name;
			return;
		case "as-given":
			slot.asGiven = piece.block;
	}
}

function parsedInput(slot: Assembling): unknown {
	if (slot.inputJson === "") return slot.input ?? {};
	try {
		return JSON.parse(slot.inputJson);
	} catch {
		return slot.inputJson;
	}
}

function blockOf(slot: Assembling): unknown[] {
	switch (slot.kind) {
		case "text":
			return [{ type: "text", text: slot.text }];
		case "thinking":
			return slot.text === ""
				? []
				: [
						{
							type: "thinking",
							thinking: slot.text,
							...(slot.signature ? { signature: slot.signature } : {}),
						},
					];
		case "tool_use":
			return [
				{
					type: "tool_use",
					...(slot.id ? { id: slot.id } : {}),
					name: slot.name ?? "?",
					input: parsedInput(slot),
				},
			];
		case "as-given":
			return [slot.asGiven];
	}
}

/** `tool_call_chunks[].args` joined per index: a tool's input when its content blocks carried none (Python). */
function argsByIndexOf(toolCallChunks: unknown): Map<number, string> {
	const byIndex = new Map<number, string>();
	if (!Array.isArray(toolCallChunks)) return byIndex;
	for (const chunk of toolCallChunks) {
		const fields = fieldsOf(chunk);
		if (typeof fields.index !== "number") continue;
		byIndex.set(
			fields.index,
			(byIndex.get(fields.index) ?? "") + textOf(fields.args),
		);
	}
	return byIndex;
}

/**
 * A reply's content, as streamed chunks or an end message gave it, as the API's `content` array. A string stays one
 * text block; nothing gives no block.
 */
function assemble(content: unknown, toolCallChunks?: unknown): unknown[] {
	const blocks = Array.isArray(content) ? content : [content];
	const slots = new Map<string, Assembling>();
	const order: string[] = [];
	for (const block of blocks) {
		const piece = pieceOf(block);
		if (piece === null || block === undefined || block === null) continue;
		add(slotFor(slots, order, fieldsOf(block).index, piece), piece);
	}
	for (const [index, args] of argsByIndexOf(toolCallChunks)) {
		const slot = slots.get(`i${index}`);
		if (slot?.kind === "tool_use" && slot.inputJson === "" && args !== "")
			slot.inputJson = args;
	}
	return order.flatMap((key) => {
		const slot = slots.get(key);
		return slot ? blockOf(slot) : [];
	});
}

/** A stored part as the block it was decoded from (index lost), so a stored reply re-assembles as a streamed one. */
function blockOfPart(part: Part): unknown {
	switch (part.type) {
		case "text":
			return { type: "text", text: part.text };
		case "thinking":
			return { type: "thinking", thinking: part.text };
		case "tool_use":
			return {
				type: "tool_use",
				name: part.name,
				input: part.input,
				...(part.id ? { id: part.id } : {}),
			};
		case "tool_result":
			return {
				type: "tool_result",
				content: part.content,
				...(part.toolUseId ? { tool_use_id: part.toolUseId } : {}),
			};
		case "json":
			return part.value;
	}
}

/** A tool_use whose input was stored as its JSON text gives the parsed value. */
function toolUseInputJson(block: unknown): unknown {
	const fields = fieldsOf(block);
	if (fields.type !== "tool_use" || typeof fields.input !== "string")
		return block;
	return { ...fields, input: undefined, partial_json: fields.input };
}

/** A reply stored before large-state#D5, re-assembled when read (no migration): its parts as blocks, assembled. */
function reassembledBlocks(parts: Part[]): unknown[] {
	return assemble(parts.map(blockOfPart).map(toolUseInputJson));
}

export const ChatReply = { assemble, reassembledBlocks };
