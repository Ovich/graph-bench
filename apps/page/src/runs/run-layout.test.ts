import { expect, test } from "bun:test";
import {
	DIVIDER,
	GAP,
	layoutOf,
	ROW,
	rowTopOf,
	runAt,
	slicesOf,
	withKept,
} from "./run-layout";

const layout = layoutOf([2, 0, 100, 1]);
const drawnOf = (...asked: Parameters<typeof withKept>) =>
	Object.fromEntries(withKept(...asked));

test("each run begins under the rows of the one before", () => {
	expect(layout.tops).toEqual([
		0,
		DIVIDER + 2 * ROW + GAP,
		2 * DIVIDER + 2 * ROW + 2 * GAP,
		3 * DIVIDER + 102 * ROW + 3 * GAP,
	]);
	expect(layout.height).toBe(4 * DIVIDER + 103 * ROW + 4 * GAP);
	expect(rowTopOf(layout, 0, 1)).toBe(DIVIDER + ROW);
});

test("the run a height falls in, its foot included", () => {
	const second = layout.tops[1] as number;
	expect(runAt(layout, 0)).toBe(0);
	expect(runAt(layout, second - 1)).toBe(0);
	expect(runAt(layout, second)).toBe(1);
	expect(runAt(layout, 1e9)).toBe(3);
});

test("only what is in view is drawn, a long run by its rows in view", () => {
	const third = layout.tops[2] as number;
	const top = third + DIVIDER + 10 * ROW;
	expect(slicesOf(layout, top, top + 5 * ROW)).toEqual([
		{ run: 2, from: 10, to: 15 },
	]);
	expect(slicesOf(layout, 0, third + 1)).toEqual([
		{ run: 0, from: 0, to: 2 },
		{ run: 1, from: 0, to: 0 },
		{ run: 2, from: 0, to: 0 },
	]);
	expect(slicesOf(layoutOf([]), 0, 100)).toEqual([]);
});

test("the opened row and those next to it stay drawn, over a run with no row", () => {
	expect(drawnOf(layout, [], [{ run: 2, row: 0 }])).toEqual({
		0: [1],
		1: [],
		2: [0, 1, 2],
		3: [0],
	});
	expect(drawnOf(layout, [], [{ run: 2, row: 50 }])[2]).toEqual([
		48, 49, 50, 51, 52,
	]);
});

test("a run's divider kept keeps the dividers next to it", () => {
	expect(Object.keys(drawnOf(layout, [], [{ run: 1, row: -1 }]))).toEqual([
		"0",
		"1",
		"2",
	]);
});
