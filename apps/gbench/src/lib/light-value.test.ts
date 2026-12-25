// A line's value: its long text cut, what a line counts of it kept.
import { expect, test } from "bun:test";
import { lightOf } from "./light-value";

test("a short value is as it was", () => {
	const value = { a: [1, null, "x"], b: { c: { d: [true] } } };
	expect(lightOf(value)).toEqual(value);
	expect(lightOf(undefined)).toBe(undefined);
});

test("a long value keeps its items, their keys and its first characters", () => {
	const message = { type: "human", content: "word ".repeat(200), kept: [[1]] };
	const cut = lightOf(Array.from({ length: 50 }, () => message));
	expect(cut).toHaveLength(50);
	expect(cut[0]?.content).toBe(`${message.content.slice(0, 295)}…`);
	for (const item of cut)
		expect(Object.keys(item)).toEqual(["type", "content", "kept"]);
	expect(cut[1]).toEqual({ type: "…", content: "…", kept: [] });
});
