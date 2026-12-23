// D2-3: a criterion's result says, for who points at it, the original's own spread in the CLI's words and figures.
import { expect, test } from "bun:test";
import { spreadWordsOf } from "@graph-bench/contracts";
import { tone } from "./experiment.fixture";
import { resultDetailsOf } from "./result-details";

const spread = { low: 0.285, high: 0.715 };

test("D2-3: the result's tooltip says the original against itself −43 to +43, as show does", () => {
	const told = resultDetailsOf({ ...tone, spread });
	expect(told).toContain("The original against itself −43 to +43.");
	// one source with the CLI's words
	expect(spreadWordsOf({ ...tone, spread })).toBe(
		"the original against itself −43 to +43",
	);
});

test("D2-3: before the original's own comparison reads a spread, the tooltip says none", () => {
	expect(
		resultDetailsOf(tone).some((line) => line.includes("against itself")),
	).toBe(false);
});
