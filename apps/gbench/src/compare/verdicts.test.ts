// Cases from one recorded run count as one in a verdict and for the fewest it needs; a comparison drawn before keeps each
// case counted alone, five enough.
import { expect, test } from "bun:test";
import type { ComparisonSetup } from "../records";
import { verdictsOf } from "./verdicts";

/** `cases` cases of one check: all fail on `a` and pass on `b`, but `lost`, the other way round. */
const readOf = (
	cases: number,
	more: Partial<ComparisonSetup>,
	lost: number[] = [],
	/** The cases not lost pass on both. */
	isEven = false,
) => {
	const names = Array.from({ length: cases }, (_, at) => `c${at}`);
	const setup = {
		experiment: 1,
		a: "original",
		b: "v2",
		selfCheck: false,
		winRateBy: "spread",
		criteria: [
			{
				name: "length",
				asks: "Short?",
				grader: "programmatic",
				nodes: "*",
				guardrail: "*",
			},
		],
		folder: "",
		pairs: names.map((of, at) => ({
			id: `p${at}`,
			case: of,
			a: `a${at}`,
			b: `b${at}`,
		})),
		files: [],
		leftOut: [],
		checksFailed: [],
		...more,
	} as ComparisonSetup;
	const [verdict] = verdictsOf(
		setup,
		names.flatMap((_, at) =>
			[`a${at}`, `b${at}`].map((item, side) => ({
				from: "checks",
				item,
				reading: "length",
				value:
					(isEven && !lost.includes(at)) || side === (lost.includes(at) ? 0 : 1)
						? 1
						: 0,
			})),
		),
	);
	return verdict;
};
const runsOf = (cases: number, runs: number) =>
	Object.fromEntries(
		Array.from({ length: cases }, (_, at) => [`c${at}`, `r${at % runs}`]),
	);

test("12 cases from 4 runs are 4: too few; from 6 they are read, each run once", () => {
	expect(readOf(12, { least: 6, runs: runsOf(12, 4) })).toMatchObject({
		standing: "too few cases",
		n: 4,
		cases: 12,
		needed: 6,
	});
	// run 0 holds 7 of the 12 cases and loses them all, the other 5 runs win theirs
	const runs = Object.fromEntries(
		Array.from({ length: 12 }, (_, at) => [
			`c${at}`,
			`r${Math.max(0, at - 6)}`,
		]),
	);
	const lopsided = readOf(12, { least: 6, runs }, [0, 1, 2, 3, 4, 5, 6]);
	expect(lopsided).toMatchObject({ n: 6, cases: 12 });
	expect(lopsided?.difference?.value).toBeCloseTo((5 - 1) / 6, 9);
	// what its two sides say is what their difference is taken of
	expect((lopsided?.sides?.b ?? 0) - (lopsided?.sides?.a ?? 0)).toBeCloseTo(
		(5 - 1) / 6,
		9,
	);
	expect(lopsided?.deltas).toHaveLength(12);
});

test("a guardrail counts runs too: one run's cases going down are one case down", () => {
	const down = [0, 1, 2, 3, 4, 5];
	const one = Object.fromEntries(
		Array.from({ length: 12 }, (_, at) => [
			`c${at}`,
			`r${Math.max(0, at - 5)}`,
		]),
	);
	expect(readOf(6, { least: 6 }, down)?.guardrail).toBe("breached");
	expect(readOf(12, { least: 6, runs: one }, down)?.guardrail).toBe(
		"drop not clear",
	);
});

test("a guardrail says what was seen, never that nothing changed: no drop, so many down, or that it cannot break", () => {
	const guard = (cases: number, down: number[], same = false) => {
		const read = readOf(cases, { least: 6 }, down, same);
		return [read?.guardrail, read?.moved.down, read?.breaksFrom];
	};
	expect(guard(10, [], true)).toEqual(["no drop seen", 0, 6]);
	expect(guard(10, [0, 3, 7], true)).toEqual(["drop not clear", 3, 6]);
	expect(guard(10, [0, 1, 2, 3, 4, 5], true)).toEqual(["breached", 6, 6]);
	expect(guard(5, [0, 1, 2, 3, 4], true)).toEqual([
		"cannot break",
		5,
		undefined,
	]);
	// every case that passed before and fails now, none other
	expect(readOf(10, { least: 6 }, [0, 3, 7], true)?.failsNow).toEqual(
		["c0", "c3", "c7"].map((of) => ({ case: of, before: "1/1", now: "0/1" })),
	);
	expect(readOf(10, { least: 6 }, [])).not.toHaveProperty("failsNow");
});

test("a comparison drawn before counts each case alone and reads five", () => {
	expect(readOf(5, {})).toMatchObject({ standing: "better", n: 5, needed: 5 });
	expect(readOf(5, { least: 6 })?.standing).toBe("too few cases");
});
