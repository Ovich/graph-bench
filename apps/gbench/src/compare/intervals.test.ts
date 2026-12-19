// The verdicts' intervals (node-replay#D16): a floored t for differences and win rates, Wilson as older comparisons were
// shown, none ever zero-width at small n; and how often a win rate reads better by chance, measured.
import { expect, test } from "bun:test";
import { intervalOf, wilsonOf, winRateOf } from "./intervals";

test("Wilson bounds at 95 % match the known values", () => {
	const twoOfTwo = wilsonOf([1, 1]);
	expect(twoOfTwo.low).toBeCloseTo(0.3424, 4);
	expect(twoOfTwo.high).toBe(1);
	// 7 of 10: [0.3968, 0.8922]
	const sevenOfTen = wilsonOf([1, 1, 1, 1, 1, 1, 1, 0, 0, 0]);
	expect(sevenOfTen.value).toBeCloseTo(0.7);
	expect(sevenOfTen.low).toBeCloseTo(0.3968, 4);
	expect(sevenOfTen.high).toBeCloseTo(0.8922, 4);
	const noneOfFive = wilsonOf([0, 0, 0, 0, 0]);
	expect(noneOfFive.low).toBeCloseTo(0, 9);
	expect(noneOfFive.high).toBeCloseTo(0.4345, 4);
});

test("a difference's interval is never zero-width: identical cases floored at one unit's variance", () => {
	const two = intervalOf([1, 1]);
	expect(two.high - two.low).toBeGreaterThan(0);
	// unit² / n = 1/2, t(1) 12.706: ±12.706 / 2
	expect(two.low).toBeCloseTo(1 - 12.706 / 2, 3);
	const spread = intervalOf([0, 1, 2, 3, 4, 5]);
	// above the floor the plain t interval: sd 1.8708, t(5) 2.571
	expect(spread.low).toBeCloseTo(2.5 - (2.571 * 1.8708) / Math.sqrt(6), 3);
	expect(intervalOf([3]).low).toBe(Number.NEGATIVE_INFINITY);
});

test("a win rate's interval: inside 0–1, and when every case agrees as narrow as the number of cases allows", () => {
	// t(n − 1) / n, as a rate: 2.776 / 5, 2.306 / 9, 2.201 / 12, 2.064 / 25
	for (const [n, off] of [
		[5, 0.2776],
		[9, 0.1281],
		[12, 0.0917],
		[25, 0.0413],
	] as const) {
		const all = (delta: number) => winRateOf(Array(n).fill(delta));
		expect(all(1)).toEqual({ value: 1, low: all(1).low, high: 1 });
		expect(all(1).low).toBeCloseTo(1 - off, 3);
		expect(all(0).low).toBeCloseTo(0.5 - off, 3);
		expect(all(0).high).toBeCloseTo(0.5 + off, 3);
		expect(all(-1).low).toBe(0);
	}
	expect(winRateOf([1])).toEqual({ value: 1, low: 0, high: 1 });
});

/** Cases of a version no better overall, three pairs each in both orders: some won, some lost, by `spread`. */
function evenCases(n: number, spread: number, by: () => number): number[] {
	const normal = () =>
		Math.sqrt(-2 * Math.log(1 - by())) * Math.cos(2 * Math.PI * by());
	return Array.from({ length: n }, () => {
		const edge = normal() * spread;
		let sum = 0;
		for (let pair = 0; pair < 3; pair++) {
			const apart = edge + normal();
			for (const lean of [-0.2, 0.2]) {
				const seen = apart + normal() * 0.5 + lean;
				sum += seen > 0.3 ? 1 : seen < -0.3 ? -1 : 0;
			}
		}
		return sum / 6;
	});
}

test("a version no better reads better at most 2.5 % of the time, at every number of cases", () => {
	// a fixed generator (mulberry32): the same draws every time
	let state = 1;
	const by = () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = Math.imul(state ^ (state >>> 15), state | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
	};
	const draws = 20_000;
	for (const n of [5, 7, 9, 12, 25])
		for (const spread of [0, 1]) {
			let wins = 0;
			for (let at = 0; at < draws; at++)
				if (winRateOf(evenCases(n, spread, by)).low > 0.5) wins++;
			// 2.5 %, and what 20,000 draws can be off by
			expect(wins / draws).toBeLessThan(0.028);
		}
});
