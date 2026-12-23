// How sure a verdict must be: 95 %, stricter at each later look at the cases that confirm a version; fixed at the draw, so a version tried since changes no earlier verdict.
import { expect, test } from "bun:test";
import { intervalOf } from "./intervals";
import { byChanceOf, verdictBarOf } from "./verdict-bar";

const versions = (n: number) =>
	[...Array(n + 1)].map((_, at) => ({ name: `v${at}`, original: at === 0 }));
/** Looks at the cases that confirm a version so far, each by an experiment on a case. */
const looked = (looks: number, experiment = 1, of = "x1") =>
	({
		comparisons: {
			confirming: () =>
				[...Array(looks)].map((_, at) => ({
					n: at + 1,
					setup: { isConfirming: true, experiment, pairs: [{ case: of }] },
				})),
			of: () => [],
		},
		cases: {
			get: (name: string) => ({
				graph: "app",
				sourceRun: name.replace(/^again-/, ""),
				taskId: "t",
			}),
		},
	}) as never;
const askedOf = (isConfirming: boolean, tried: number, rubric = 1) => ({
	isConfirming,
	experiment: {
		n: 1,
		criteria: [],
		rubric,
		versions: versions(tried),
		askedOn: () => new Map(),
		samplesOf: () => [],
	},
	a: "v0",
	b: "v1",
	samples: { a: [], b: [] },
	cases: ["x1", "x2"],
});

test("95 % on the cases worked on, whatever the versions tried and the questions changed", () => {
	expect(verdictBarOf(looked(0), askedOf(false, 5), 9)).toEqual({
		confidence: 0.95,
		least: 6,
		tried: 5,
		rubric: 1,
	});
	expect(verdictBarOf(looked(0), askedOf(false, 1, 5), 9).confidence).toBe(
		0.95,
	);
});

test("each look at the cases that confirm is stricter; a comparison drawn again is the same look", () => {
	const bar = (looks: number, n: number) =>
		verdictBarOf(looked(looks), askedOf(true, 2), n);
	expect([0, 1, 2].map((looks) => bar(looks, 9).confidence)).toEqual([
		0.95, 0.975, 0.9875,
	]);
	expect(bar(2, 2).look).toBe(2);
	// the fewest cases follow: winning them all by luck stays as rare as promised
	expect([0, 1, 2, 3].map((looks) => bar(looks, 9).least)).toEqual([
		6, 7, 8, 9,
	]);
});

test("looks at the same recorded inputs count across experiments, under whatever tag; those at other inputs do not", () => {
	const bar = (experiment: number, of: string) =>
		verdictBarOf(looked(2, experiment, of), askedOf(true, 1), 9);
	expect(bar(7, "again-x1")).toMatchObject({
		look: 3,
		lookedIn: [7],
		confidence: 0.9875,
	});
	expect(bar(7, "y1").look).toBe(1);
	expect(bar(1, "x2")).not.toHaveProperty("lookedIn");
});

test("a stricter bar widens the interval by the law's own figures, never past what it holds", () => {
	const half = (confidence: number) => {
		const { value, high } = intervalOf([1, 2, 3, 4, 5], 1, confidence);
		return ((high - value) * Math.sqrt(5)) / Math.sqrt(2.5);
	};
	// Student's t, 4 degrees of freedom: 2.776 at 95 %, 3.495 at 97.5 %, 4.604 at 99 %
	expect(half(0.95)).toBeCloseTo(2.776, 3);
	expect(half(0.975)).toBeCloseTo(3.495, 3);
	expect(half(0.99)).toBeCloseTo(4.604, 3);
});

test("by chance: 1 in 40 for one version at 95 %, 1 in 8 over five, 1 in 40 again once the bar is shared", () => {
	expect(byChanceOf(0.95, 1)).toBe("1 in 40");
	expect(byChanceOf(0.95, 5)).toBe("1 in 8");
	expect(byChanceOf(0.99, 5)).toBe("1 in 40");
});
