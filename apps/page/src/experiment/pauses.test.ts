// Where the work paused: read from the gaps themselves, whatever the pace.
import { expect, test } from "bun:test";
import { pauseFrom, workSpanWordsOf } from "./pauses";

const minutes = (gaps: number[]) => gaps.map((gap) => gap * 60_000);
const from = (gaps: number[]) => {
	const found = pauseFrom(minutes(gaps));
	return found === undefined ? undefined : found / 60_000;
};

test("rounds of about five minutes, a quarter of an hour apart: the shortest of those gaps is a pause, a longer one too", () => {
	expect(from([1, 2, 1, 13, 1, 1, 2, 1, 38, 2, 1, 1])).toBe(13);
	expect(from([1, 2, 1, 13, 1, 1, 2, 1, 1290, 2, 1, 1])).toBe(13);
});

test("an even pace has no pause, nor sends a few seconds apart, nor two ideas alone", () => {
	expect(from([4, 5, 6, 5, 4, 7])).toBeUndefined();
	expect(from([0.1, 0.1, 1.9, 0.1, 0.2])).toBeUndefined();
	expect(from([600])).toBeUndefined();
	expect(from([])).toBeUndefined();
});

test("where long gaps stand between nearly every row none is drawn, unless fewer are longer still", () => {
	expect(from([1, 20, 25, 1, 30, 22])).toBeUndefined();
	expect(from([1, 20, 25, 1, 30, 22, 900])).toBe(900);
});

test("a span in minutes, hours, then days", () => {
	expect(
		[1, 59, 60, 130, 4320].map((m) => workSpanWordsOf(m * 60_000)),
	).toEqual(["1 min", "59 min", "1 h", "2 h 10 min", "3 days"]);
});
