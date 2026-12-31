// V9-3: `show compare:<n>` counts its pairs in words that agree with the count.
import { expect, test } from "bun:test";
import { comparedText } from "./reading/comparison-state";

test("what a comparison rests on is told in replays; the original against itself, in times two of them", () => {
	const text = (pairs: number, selfCheck = false, cases = 9, threads = cases) =>
		comparedText({ pairs, cases, threads, selfCheck });
	expect([text(1), text(27)]).toEqual(["1 replay", "27 replays"]);
	expect([text(1, true), text(9, true)]).toEqual([
		"1 time two replays",
		"9 times two replays",
	]);
	expect(text(27, false, 9, 2)).toBe("27 replays · 9 cases from 2 threads");
});
