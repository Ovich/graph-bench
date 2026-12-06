import { expect, test } from "bun:test";
import { jsonInText } from "../lib/read-json";
import { defaultModeOf, modesOf } from "./state-modes";

test("thread shows and opens first only for a thread with more than one run", () => {
	expect(defaultModeOf(1)).toBe("changes");
	expect(modesOf(1)).toEqual(["snapshot", "changes"]);
	expect(defaultModeOf(3)).toBe("thread");
	expect(modesOf(3)).toContain("thread");
});

test("JSON in a string: whole, after a text prefix, escaped once; none in plain text", () => {
	expect(jsonInText('{"a": 1}')).toEqual({ prefix: "", value: { a: 1 } });
	expect(jsonInText("Result: [1, 2]")).toEqual({
		prefix: "Result:",
		value: [1, 2],
	});
	expect(jsonInText('{\\"a\\": [true]}')).toEqual({
		prefix: "",
		value: { a: [true] },
	});
	expect(jsonInText("a sentence {not json}")).toBeNull();
	expect(jsonInText("42")).toBeNull();
});
