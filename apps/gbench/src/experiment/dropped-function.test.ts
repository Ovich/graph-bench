// T137: replays that fail early on a function the capture dropped say so, the error tied to the dropped path.
import { expect, test } from "bun:test";
import { droppedFunctionWords } from "./replays";

test("T137: 'frame.endWith is not a function' is tied to the dropped input.handed.frame.endWith, with the fix", () => {
	expect(
		droppedFunctionWords("TypeError: frame.endWith is not a function", [
			"input.handed.frame.endWith",
		]),
	).toBe(
		"the replays call input.handed.frame.endWith, a function dropped at capture\nfill: input.handed.frame.endWith as data in the input your app gives the graph, then record its runs again",
	);
	// another error, or no such path: nothing said
	expect(
		droppedFunctionWords("TypeError: x is not a function", [
			"input.handed.frame.endWith",
		]),
	).toBeUndefined();
	expect(droppedFunctionWords("RangeError: too deep", [])).toBeUndefined();
});
