// T127 round 2: the index says how old what it shows is, as it lags the CLI by its read and the sizes' measure.
import { expect, test } from "bun:test";
import { listedAgeWords } from "./index-words";

test("the index's listing says when it was read, the sizes' own lag in its title", () => {
	const at = new Date(2026, 11, 22, 17, 6, 41).getTime();
	expect(listedAgeWords(at)).toEqual({
		words: "read 17:06:41",
		title:
			"the index reads the projects every 15 s; a size on disk is measured at most 30 s before",
	});
});
