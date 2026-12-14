import { expect, test } from "bun:test";
import { workSpanWordsOf } from "./work-span";

test("a span in minutes, hours, then days", () => {
	expect(
		[1, 59, 60, 130, 4320].map((m) => workSpanWordsOf(m * 60_000)),
	).toEqual(["1 min", "59 min", "1 h", "2 h 10 min", "3 days"]);
});
