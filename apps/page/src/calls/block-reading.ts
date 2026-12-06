// How a call's blocks read (large-state#D12, US9): a block identical to an earlier one reads "same as <path>", a long
// one folds, and JSON inside a block's text (whole, after a text prefix, or escaped in a string) is found for the
// page's JSON viewer.
import type { Block } from "@graph-bench/contracts";
import { BLOCK_FOLD_CHARS, SAME_AS_MIN_CHARS } from "./consts";

/** Each block's address that repeats an earlier block (same type, same text), with the earlier block's address. */
export function sameAsOf(blocks: Block[]): Map<string, string> {
	const firstByText = new Map<string, string>();
	const sameAs = new Map<string, string>();
	for (const block of blocks) {
		if (block.text.length < SAME_AS_MIN_CHARS) continue;
		const key = `${block.type}\n${block.text}`;
		const first = firstByText.get(key);
		if (first === undefined) firstByText.set(key, block.address);
		else sameAs.set(block.address, first);
	}
	return sameAs;
}

/** Whether a block's text folds until "show all" is pressed. */
export const foldsText = (text: string): boolean =>
	text.length > BLOCK_FOLD_CHARS;

/** The text shown while folded. */
export const foldedText = (text: string): string =>
	text.slice(0, BLOCK_FOLD_CHARS);

const parsed = (text: string): { value: unknown } | null => {
	try {
		return { value: JSON.parse(text) };
	} catch {
		return null;
	}
};

const isStructured = (value: unknown): boolean =>
	typeof value === "object" && value !== null;

/** A JSON string that holds JSON (escaped), read once more; else the value as it is. */
function unescaped(value: unknown): unknown {
	if (typeof value !== "string") return value;
	const inner = parsed(value.trim());
	return inner && isStructured(inner.value) ? inner.value : value;
}

/**
 * The JSON a block's text holds: the whole text, or what follows a text prefix (`save {"ids": …}`), an escaped JSON
 * string read through; null when the text holds no object or array.
 */
export function jsonOf(
	text: string,
): { prefix: string; value: unknown } | null {
	const trimmed = text.trim();
	const whole = parsed(trimmed);
	if (whole) {
		const value = unescaped(whole.value);
		return isStructured(value) ? { prefix: "", value } : null;
	}
	for (const opener of ["{", "["]) {
		const at = text.indexOf(opener);
		if (at <= 0) continue;
		const tail = parsed(text.slice(at).trim());
		if (tail && isStructured(tail.value))
			return { prefix: text.slice(0, at), value: tail.value };
	}
	return null;
}
