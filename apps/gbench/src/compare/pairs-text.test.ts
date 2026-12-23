// V9-3: `show compare:<n>` counts its pairs in words that agree with the count.
import { expect, test } from "bun:test";
import { pairsText } from "./comparison-state";

test("V9-3: one pair reads `1 pair`, more read `pairs`", () => {
	expect(pairsText({ pairs: 1, cases: 1, threads: 1 })).toBe("1 pair");
	expect(pairsText({ pairs: 27, cases: 9, threads: 9 })).toBe("27 pairs");
});
