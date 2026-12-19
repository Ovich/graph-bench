// How sure a verdict must be: 95 % on tuning while test cases will check the keep, stricter over the versions tried without
// them, and at each later look at the test cases; fixed at the draw, so a version tried since changes no earlier verdict.
import { expect, test } from "bun:test";
import { intervalOf, wilsonOf } from "./intervals";
import { byChanceOf, verdictBarOf } from "./verdict-bar";

const versions = (n: number) =>
	[...Array(n + 1)].map((_, at) => ({ name: `v${at}`, original: at === 0 }));
/** Looks at the test cases so far, each by an experiment on a case. */
const looked = (looks: number, experiment = 1, of = "x1") =>
	({
		comparisons: {
			onTest: () =>
				[...Array(looks)].map((_, at) => ({
					n: at + 1,
					setup: { set: "test", experiment, pairs: [{ case: of }] },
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
const askedOf = (
	set: "tuning" | "test",
	tried: number,
	on: { tuning: string[]; test?: string[] },
	rubric = 1,
) => ({
	set,
	experiment: {
		n: 1,
		criteria: [],
		rubric,
		versions: versions(tried),
		cases: on,
		replays: 3,
		samplesOf: () => [],
	},
	a: "v0",
	b: "v1",
	samples: { a: [], b: [] },
	cases: ["x1", "x2"],
});
const cases = { tuning: ["t1"], test: ["x1"] };

test("on tuning 95 % with test cases, whatever the versions tried; without them 5 % shared over those tried", () => {
	const bar = (tried: number, hasTest: boolean) =>
		verdictBarOf(
			looked(0),
			askedOf("tuning", tried, hasTest ? cases : { tuning: cases.tuning }),
			9,
		);
	expect(bar(5, true)).toEqual({
		confidence: 0.95,
		least: 6,
		tried: 5,
		rubric: 1,
	});
	expect(bar(1, false).confidence).toBeCloseTo(0.95, 12);
	expect(bar(5, false).confidence).toBeCloseTo(0.99, 12);
	// questions changed are as many more tries at reading better by chance
	const changed = (rubric: number, hasTest: boolean) =>
		verdictBarOf(
			looked(0),
			askedOf("tuning", 1, hasTest ? cases : { tuning: cases.tuning }, rubric),
			9,
		).confidence;
	expect(changed(5, false)).toBeCloseTo(0.99, 12);
	expect(changed(5, true)).toBeCloseTo(0.95, 12);
});

test("each look at the test cases is stricter; a comparison drawn again is the same look", () => {
	const bar = (looks: number, n: number) =>
		verdictBarOf(looked(looks), askedOf("test", 2, cases), n);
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
		verdictBarOf(looked(2, experiment, of), askedOf("test", 1, cases), 9);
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
	// the normal's: 2.2414 at 97.5 %
	expect(wilsonOf([1, 1, 1, 1, 1, 1], 0.975).low).toBeCloseTo(
		6 / (6 + 2.2414 ** 2),
		4,
	);
});

test("by chance: 1 in 40 for one version at 95 %, 1 in 8 over five, 1 in 40 again once the bar is shared", () => {
	expect(byChanceOf(0.95, 1)).toBe("1 in 40");
	expect(byChanceOf(0.95, 5)).toBe("1 in 8");
	expect(byChanceOf(0.99, 5)).toBe("1 in 40");
});
