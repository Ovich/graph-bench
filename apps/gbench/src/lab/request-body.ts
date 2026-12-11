// A request body as bytes and its blocks' spans (call-labs#D3, #D11, #D14, #1114): a send splices only changed
// spans and top-level keys into its parent's body, never re-serializes it, so an unchanged byte stays the same byte.

import type { Span } from "@graph-bench/langgraph";
import { JsonBytes } from "./json-bytes";

/** A block's place in a body, as the rebuild records it: UTF-8 byte offsets, [start, end). */
export type BlockSpan = Span;

export interface SpannedBody {
	body: Buffer;
	spans: BlockSpan[];
}

/** One change to a body's bytes; `span` the block it writes, none for a key or a removal. */
interface ByteEdit {
	start: number;
	end: number;
	bytes: Buffer;
	span?: BlockSpan;
}

/** A change a send makes to its parent's body. */
export type BodyChange =
	| { kind: "block"; address: string; literal: string }
	| { kind: "key"; key: string; value: unknown }
	| { kind: "drop-key"; key: string }
	| {
			kind: "drop-block";
			address: string;
			whole?: { start: number; end: number };
	  };

/** Each top-level key of a JSON object body and its value's bytes, in order; the commas that bind each key beside it. */
export function topLevelKeys(body: Buffer): {
	key: string;
	start: number;
	end: number;
	keyStart: number;
	/** The comma before the key, absent for the first key. */
	commaBefore?: number;
	/** Just past the comma after the value, or the value's end when none follows. */
	afterComma: number;
}[] {
	const json = new JsonBytes(body);
	return json.members(json.root()).map((member) => {
		const commaBefore = json.commaBefore(member.keyStart);
		return {
			key: member.key,
			start: member.value.start,
			end: member.value.end,
			keyStart: member.keyStart,
			...(commaBefore === undefined ? {} : { commaBefore }),
			afterComma: json.afterCommaOf(member.value.end),
		};
	});
}

/** The top-level values of a body, parsed. */
export function topLevelValues(body: Buffer): Record<string, unknown> {
	return Object.fromEntries(
		topLevelKeys(body).map(({ key, start, end }) => [
			key,
			JSON.parse(body.subarray(start, end).toString("utf8")),
		]),
	);
}

/** A text as a JSON string literal encoded as `like` was: non-ASCII escaped when it escaped it (Python's ensure_ascii). */
export function textLiteral(text: string, like: string): string {
	const literal = JSON.stringify(text);
	const escapesNonAscii =
		/\\u[0-9a-fA-F]{4}/.test(like) &&
		[...like].every((char) => char.charCodeAt(0) < 0x80);
	if (!escapesNonAscii) return literal;
	return [...literal]
		.map((char) => {
			const code = char.charCodeAt(0);
			if (code < 0x80) return char;
			return [...char]
				.map((unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`)
				.join("");
		})
		.join("");
}

function editsOf(parent: SpannedBody, changes: BodyChange[]): ByteEdit[] {
	const keys = topLevelKeys(parent.body);
	const closing = parent.body.lastIndexOf(0x7d);
	return changes.flatMap((change): ByteEdit[] => {
		switch (change.kind) {
			case "block": {
				const span = parent.spans.find(
					(each) => each.address === change.address,
				);
				if (!span) return [];
				return [
					{
						start: span.start,
						end: span.end,
						bytes: Buffer.from(change.literal, "utf8"),
						span,
					},
				];
			}
			case "drop-block": {
				// a text block's span is its text alone: `whole` is its object, so the drop leaves valid JSON
				const span =
					change.whole ??
					parent.spans.find((each) => each.address === change.address);
				if (!span) return [];
				const before = parent.body[span.start - 1] === 0x2c;
				const after = parent.body[span.end] === 0x2c;
				return [
					{
						start: before ? span.start - 1 : span.start,
						end: !before && after ? span.end + 1 : span.end,
						bytes: Buffer.alloc(0),
					},
				];
			}
			case "key": {
				const held = keys.find((each) => each.key === change.key);
				const value = Buffer.from(JSON.stringify(change.value), "utf8");
				if (held) return [{ start: held.start, end: held.end, bytes: value }];
				const pair = `${keys.length ? "," : ""}${JSON.stringify(change.key)}:`;
				return [
					{
						start: closing,
						end: closing,
						bytes: Buffer.concat([Buffer.from(pair, "utf8"), value]),
					},
				];
			}
			case "drop-key": {
				const index = keys.findIndex((each) => each.key === change.key);
				const held = keys[index];
				if (!held) return [];
				// its comma goes with it: the one before, or the one after for the first key
				return [
					held.commaBefore !== undefined
						? { start: held.commaBefore, end: held.end, bytes: Buffer.alloc(0) }
						: {
								start: held.keyStart,
								end: Math.min(held.afterComma, closing),
								bytes: Buffer.alloc(0),
							},
				];
			}
			default:
				return [];
		}
	});
}

/** The parent's body with each change spliced in, its spans moved with the bytes (call-labs#D3). */
export function splicedBody(
	parent: SpannedBody,
	changes: BodyChange[],
): SpannedBody {
	const edits = editsOf(parent, changes).sort(
		(left, right) => left.start - right.start,
	);
	const pieces: Buffer[] = [];
	const spans: BlockSpan[] = [];
	let read = 0;
	let shift = 0;
	const dropped = new Set(
		changes.flatMap((change) =>
			change.kind === "drop-block" ? [change.address] : [],
		),
	);
	for (const edit of edits) {
		pieces.push(parent.body.subarray(read, edit.start), edit.bytes);
		const delta = edit.bytes.length - (edit.end - edit.start);
		if (edit.span)
			spans.push({
				...edit.span,
				start: edit.start + shift,
				end: edit.start + shift + edit.bytes.length,
			});
		shift += delta;
		read = edit.end;
	}
	pieces.push(parent.body.subarray(read));
	const edited = new Set(spans.map((span) => span.address));
	// a block inside a dropped key goes with it
	const cut = edits.filter((edit) => edit.bytes.length === 0 && !edit.span);
	for (const span of parent.spans) {
		if (edited.has(span.address) || dropped.has(span.address)) continue;
		if (cut.some((edit) => edit.start <= span.start && span.end <= edit.end))
			continue;
		const before = edits
			.filter((edit) => edit.end <= span.start)
			.reduce(
				(sum, edit) => sum + edit.bytes.length - (edit.end - edit.start),
				0,
			);
		spans.push({ ...span, start: span.start + before, end: span.end + before });
	}
	spans.sort((left, right) => left.start - right.start);
	return { body: Buffer.concat(pieces), spans };
}
