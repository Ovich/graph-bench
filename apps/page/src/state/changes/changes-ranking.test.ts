// The words of a changed channel's row, from its shape.
import { expect, test } from "bun:test";
import { badgeOf, shapeWordsOf } from "./changes-ranking";

test("badges and words come from the shape", () => {
	expect(
		badgeOf({
			shape: "appended",
			items: [{ type: "ai", content: "hi" }],
		}),
	).toBe("+1 message");
	expect(badgeOf({ shape: "appended", items: [1, 2] })).toBe("+2 items");
	expect(
		badgeOf({
			shape: "keyed",
			keyedBy: "id",
			rows: [
				{ key: "[id=a]", how: "changed", old: 1, new: 2 },
				{ key: null, how: "added", old: undefined, new: 3 },
			],
		}),
	).toBe("1 changed · 1 added");
	expect(
		badgeOf({
			shape: "text",
			segments: [
				{ how: "same", text: "a" },
				{ how: "added", text: "b" },
			],
		}),
	).toBe("text · 1 passage changed");
	expect(badgeOf({ shape: "scalar", old: "x", new: "y" })).toBe('"x" → "y"');
	expect(shapeWordsOf({ shape: "keyed", keyedBy: null, rows: [] })).toBe(
		"items by value",
	);
});
