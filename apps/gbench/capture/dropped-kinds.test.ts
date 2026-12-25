// T137: what the capture drops of an input is told by kind: a function the graph calls is what a replay can't give back.
import { expect, test } from "bun:test";
import { dataOf } from "./node/kept-values.mjs";

test("T137: a function nested in the input is dropped and told a function; a class instance, a symbol, apart", () => {
	const dropped: string[] = [];
	const kinds: Record<string, string> = {};
	class Clock {}
	const kept = dataOf(
		{
			handed: { frame: { text: "cv", endWith: (end: string) => end } },
			at: new Clock(),
			mark: Symbol("m"),
		},
		"input",
		dropped,
		undefined,
		kinds as never,
	);
	expect(kept).toEqual({ handed: { frame: { text: "cv" } } });
	expect(kinds).toEqual({
		"input.handed.frame.endWith": "function",
		"input.at": "class instance",
		"input.mark": "symbol",
	});
	expect(dropped).toEqual(Object.keys(kinds));
});
