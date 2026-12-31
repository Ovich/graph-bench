import { expect, test } from "bun:test";
import { contextDiffOf } from "./context-diff";

const message = (id: string | null, ...texts: string[]) => ({
	role: "user",
	id,
	blocks: texts.map((text) => ({ type: "text", text })),
});
const at = (index: number) => `g/r1/0002:messages[${index}]`;

test("D23: messages paired by id, else position; blocks diffed", () => {
	const items = contextDiffOf(
		[message("a", "hi"), message("b", "x"), message("c", "gone")],
		[message("b", "x", "more"), message("a", "hi"), message("d", "new")],
		at,
	);
	expect(items.map((item) => [item.messageId, item.change])).toEqual([
		["b", "changed"],
		["a", "same"],
		["d", "added"],
		["c", "removed"],
	]);
	expect(items[0]?.blocks).toEqual([
		{ change: "added", type: "text", text: "more" },
	]);
});

test("D23: without ids, by position", () => {
	const items = contextDiffOf(
		[message(null, "a"), message(null, "b")],
		[message(null, "a"), message(null, "B"), message(null, "c")],
		at,
	);
	expect(items.map((item) => item.change)).toEqual([
		"same",
		"changed",
		"added",
	]);
});
