// How a call's blocks read (large-state#D12, US9): a block identical to an earlier one reads "same as <path>", a long
// one folds. JSON in a block's text is `lib/read-json`'s `jsonInText`.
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
