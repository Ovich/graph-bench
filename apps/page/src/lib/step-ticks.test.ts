// The State page's step numbers (V2-6): with 201 steps, as many as fit, at a round interval, never run together at the
// widths the steps' column has at 1536 and 1920; the step shown always named, its close neighbours not.
import { expect, test } from "bun:test";
import { isNamed, tickEvery } from "./step-ticks";

/** The named steps' left edges, in pixels, in a column `width` wide of `count` equal steps. */
const namedAt = (count: number, width: number, shown?: number) => {
	const every = tickEvery(count, width, count - 1);
	return Array.from({ length: count }, (_, index) => index)
		.filter((index) => isNamed(index, every, shown))
		.map((index) => (index * width) / count);
};

test("201 steps: numbers a label's room apart at both sizes, at a round interval", () => {
	// three digits, their padding and a gap
	const room = 3 * 7 + 12;
	for (const width of [260, 420, 640]) {
		const edges = namedAt(201, width);
		expect(edges.length).toBeGreaterThan(3);
		for (let at = 1; at < edges.length; at++)
			expect(
				(edges[at] as number) - (edges[at - 1] as number),
			).toBeGreaterThanOrEqual(room);
	}
	expect([260, 420, 640].map((width) => tickEvery(201, width, 200))).toEqual([
		50, 20, 20,
	]);
});

test("the step shown is always named; on the interval but within one interval of it, a number is left out", () => {
	expect(isNamed(105, 20, 105)).toBe(true);
	expect(isNamed(100, 20, 105)).toBe(false);
	expect(isNamed(120, 20, 105)).toBe(false);
	expect(isNamed(140, 20, 105)).toBe(true);
	// few steps: every one
	expect(tickEvery(8, 420, 7)).toBe(1);
	// before the column is measured: as many as 14
	expect(tickEvery(201, 0, 200)).toBe(20);
});
