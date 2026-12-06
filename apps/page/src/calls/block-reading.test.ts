import { expect, test } from "bun:test";
import type { Block } from "@graph-bench/contracts";
import { foldedText, foldsText, sameAsOf } from "./block-reading";

const block = (address: string, text: string): Block => ({
	address,
	role: "user",
	type: "text",
	chars: text.length,
	cacheControl: false,
	text,
});

test("a block identical to an earlier one reads as the first; a short repeat does not", () => {
	const long = "the requirements as gathered, one per line, ".repeat(3);
	const sameAs = sameAsOf([
		block("messages[0].content[0]", long),
		block("messages[1].content[0]", "ok"),
		block("messages[2].content[0]", long),
		block("messages[3].content[0]", "ok"),
		block("messages[4].content[0]", long),
	]);
	expect([...sameAs]).toEqual([
		["messages[2].content[0]", "messages[0].content[0]"],
		["messages[4].content[0]", "messages[0].content[0]"],
	]);
});

test("a block over 1,000 characters folds to its first 1,000", () => {
	expect(foldsText("x".repeat(1_000))).toBe(false);
	expect(foldsText("x".repeat(1_001))).toBe(true);
	expect(foldedText("x".repeat(1_500))).toHaveLength(1_000);
});
