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

/** A fixed generator (mulberry32): the same draws every time. */
let state = 1;
const by = () => {
	state = (state + 0x6d2b79f5) >>> 0;
	let t = Math.imul(state ^ (state >>> 15), state | 1);
	t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
	return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
};
const normal = () =>
	Math.sqrt(-2 * Math.log(1 - by())) * Math.cos(2 * Math.PI * by());

/** A case of made-up judges: `pairs` of them, each read in both orders, by the case's own edge and what a run adds. */
function caseOf(
	edge: number,
	{ pairs = 3, run = normal, pull = 0.2, tie = 0.3 } = {},
): number {
	let sum = 0;
	for (let pair = 0; pair < pairs; pair++) {
		const apart = edge + run();
		for (const lean of [-pull, pull]) {
			const seen = apart + normal() * 0.5 + lean;
			sum += seen > tie ? 1 : seen < -tie ? -1 : 0;
		}
	}
	return sum / (2 * pairs);
}
/** Most cases gain a little and a share loses outright, so that it is even over all. */
const lopsided = (lost: number, gain: number) => () =>
	caseOf(by() < lost ? -4 : gain);

/** A case won or lost outright as a coin falls, a share of them tied. */
const coin = (tied: number) => () => (by() < tied ? 0 : by() < 0.5 ? 1 : -1);
/** Laplace's law: more far-off values than the normal's. */
const doubled = () => {
	const at = by() - 0.5;
	return -Math.sign(at) * Math.log(1 - 2 * Math.abs(at));
};

/** Versions no better overall, and the most one read "better" at any of these numbers of cases, measured, in %. */
const EVEN: [string, () => number, number][] = [
	["the same code", () => caseOf(0), 2.4],
	["cases differ", () => caseOf(normal()), 2.5],
	["cases differ, one sample each", () => caseOf(normal(), { pairs: 1 }), 3.2],
	[
		"cases differ, ten samples each",
		() => caseOf(normal(), { pairs: 10 }),
		2.4,
	],
	[
		"runs differ wildly",
		() =>
			caseOf(normal(), {
				run: () => normal() / Math.sqrt(-Math.log(1 - by())),
			}),
		2.4,
	],
	["some cases differ wildly", () => caseOf(2 * doubled()), 2.8],
	[
		"a strong pull to the first output",
		() => caseOf(normal(), { pull: 1 }),
		2.3,
	],
	["judges tie often", () => caseOf(normal(), { tie: 1.2 }), 2.2],
	["two camps, for and against", () => caseOf(by() < 0.5 ? 1.2 : -1.2), 2.6],
	["each case won or lost outright", coin(0), 3.5],
	["the same, a third tied", coin(1 / 3), 3],
	["the same, two thirds tied", coin(2 / 3), 2.6],
	["10 % of cases lose outright", lopsided(0.1, 0.164), 3.1],
	["20 % of cases lose outright", lopsided(0.2, 0.375), 3.9],
	["30 % of cases lose outright", lopsided(0.3, 0.664), 4.7],
];

test("how often a version no better reads better on made-up judges: about the 2.5 % promised where cases differ evenly, up to 3.5 % where each is won or lost outright, 4.7 % where most gain a little and some lose outright", () => {
	const draws = 10_000;
	for (const [name, next, most] of EVEN)
		for (const n of [6, 8, 12, 25]) {
			let wins = 0;
			for (let at = 0; at < draws; at++)
				if (winRateOf(Array.from({ length: n }, next)).low > 0.5) wins++;
			// and what 10,000 draws can be off by
			expect((100 * wins) / draws, `${name}, ${n} cases`).toBeLessThan(
				most + 0.7,
			);
		}
});
