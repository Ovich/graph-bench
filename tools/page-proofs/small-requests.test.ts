import { expect, test } from "bun:test";
import { waitsBetween } from "./small-requests";

test("time waited is counted once, however many requests waited through it", () => {
	const waits = [
		{ at: 0, ms: 10 },
		{ at: 100, ms: 300 },
		{ at: 150, ms: 250 },
		{ at: 500, ms: 60 },
	];
	const { share, longest } = waitsBetween(waits, 0, 1_000);
	expect(share).toBeCloseTo(0.3);
	expect(longest).toBe(300);
});

test("a wait past the end counts until it, one sent outside not at all", () => {
	const waits = [
		{ at: -50, ms: 500 },
		{ at: 900, ms: 400 },
		{ at: 1_000, ms: 900 },
	];
	expect(waitsBetween(waits, 0, 1_000)).toEqual({
		share: 0.1,
		ninetyFifth: 400,
		longest: 400,
	});
});

test("95 of 100 waited no longer than the 95th", () => {
	const waits = Array.from({ length: 100 }, (_, at) => ({ at, ms: at + 1 }));
	const { ninetyFifth } = waitsBetween(waits, 0, 100);
	expect(ninetyFifth).toBeGreaterThanOrEqual(95);
	expect(ninetyFifth).toBeLessThanOrEqual(96);
});
