// The verdicts' intervals (node-replay#D16): Wilson for win rates against known values, a floored t for differences,
// neither ever zero-width at small n.
import { expect, test } from "bun:test";
import { intervalOf, wilsonOf } from "./intervals";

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
