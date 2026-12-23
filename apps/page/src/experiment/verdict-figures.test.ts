// The page says a verdict's figures in the contracts' score words: float noise and −0 read 0, as on the CLI.
import { expect, test } from "bun:test";
import type { OverviewVerdict } from "@graph-bench/contracts";
import { figureOf, intervalWordsOf } from "./verdict-figures";

const lost: OverviewVerdict = {
	reading: "nothing-lost",
	grader: "programmatic",
	standing: "no clear difference",
	n: 8,
	moved: { up: 0, down: 0 },
	difference: { value: -2e-16, low: -0.42, high: 0.28 },
};

test("a figure or a bound of float noise reads 0 on the page, a small change stays", () => {
	expect(figureOf(lost)).toBe("0");
	expect(intervalWordsOf(lost)).toBe("−42 to +28");
	const noise = { ...lost, difference: { value: 2e-16, low: -0, high: 2e-16 } };
	expect(figureOf(noise)).toBe("0");
	expect(intervalWordsOf(noise)).toBe("0 to 0");
	expect(
		figureOf({ ...lost, difference: { value: -0.004, low: -1, high: 1 } }),
	).toBe("−0.4");
});
