// Cases of one thread count as one in a verdict and for the fewest it needs; a comparison drawn before keeps its rule: those
// of one run, or each case counted alone, five enough.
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
const threadsOf = (cases: number, threads: number) =>
	Object.fromEntries(
		Array.from({ length: cases }, (_, at) => [`c${at}`, `r${at % threads}`]),
	);

test("12 cases from 4 threads are 4: too few; from 6 they are read, each thread once", () => {
	expect(readOf(12, { least: 6, threads: threadsOf(12, 4) })).toMatchObject({
		standing: "too few cases",
		n: 4,
		cases: 12,
		needed: 6,
	});
	// thread 0 holds 7 of the 12 cases and loses them all, the other 5 win theirs
	const threads = Object.fromEntries(
		Array.from({ length: 12 }, (_, at) => [
			`c${at}`,
			`r${Math.max(0, at - 6)}`,
		]),
	);
	const lopsided = readOf(12, { least: 6, threads }, [0, 1, 2, 3, 4, 5, 6]);
	expect(lopsided).toMatchObject({ n: 6, cases: 12 });
	expect(lopsided?.difference?.value).toBeCloseTo((5 - 1) / 6, 9);
	// what its two sides say is what their difference is taken of
	expect((lopsided?.sides?.b ?? 0) - (lopsided?.sides?.a ?? 0)).toBeCloseTo(
		(5 - 1) / 6,
		9,
	);
	expect(lopsided?.deltas).toHaveLength(12);
});

test("a pass rate's interval never leaves −1 to 1, whatever so few cases allow", () => {
	const { low, high } = readOf(2, { least: 6 })?.difference ?? {};
	expect([low, high]).toEqual([-1, 1]);
});

test("a guardrail counts threads too: one thread's cases going down are one case down", () => {
	const down = [0, 1, 2, 3, 4, 5];
	const one = Object.fromEntries(
		Array.from({ length: 12 }, (_, at) => [
			`c${at}`,
			`r${Math.max(0, at - 5)}`,
		]),
	);
	expect(readOf(6, { least: 6 }, down)?.guardrail).toBe("breached");
	expect(readOf(12, { least: 6, threads: one }, down)?.guardrail).toBe(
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
	expect(readOf(12, { least: 6, runs: threadsOf(12, 6) })).toMatchObject({
		n: 6,
		countedBy: "run",
	});
});

test("worse is read at 95 % whatever the bar, better at the bar: judging again washes neither way", () => {
	// 8 cases, 4 of them down (or up), 4 even: past 95 %, not past 98.75 %
	const read = (down: boolean, confidence: number, threads?: object) => {
		const names = Array.from({ length: 8 }, (_, at) => `c${at}`);
		const [verdict] = verdictsOf(
			{
				experiment: 1,
				a: "original",
				b: "v2",
				selfCheck: false,
				winRateBy: "spread",
				confidence,
				least: 8,
				criteria: [{ name: "kind", asks: "?", grader: "single", nodes: "*" }],
				folder: "",
				pairs: names.map((of) => ({
					id: of,
					case: of,
					a: `a-${of}`,
					b: `b-${of}`,
				})),
				files: [
					{
						grader: "single",
						path: "f.txt",
						answers: "f.jsonl",
						reading: "kind",
						items: names.flatMap((of) => [
							{ id: `a-${of}`, samples: [`a-${of}`] },
							{ id: `b-${of}`, samples: [`b-${of}`] },
						]),
					},
				],
				leftOut: [],
				checksFailed: [],
				...threads,
			} as unknown as ComparisonSetup,
			names.flatMap((of, at) => [
				{ from: "f.jsonl", item: `a-${of}`, reading: "kind", value: 3 },
				{
					from: "f.jsonl",
					item: `b-${of}`,
					reading: "kind",
					value: 3 + (at < 4 ? (down ? -1 : 1) : 0),
				},
			]),
		);
		return verdict;
	};
	const threads = {
		threads: Object.fromEntries(
			[...Array(8)].map((_, at) => [`c${at}`, `t${at}`]),
		),
	};
	expect(read(false, 0.95, threads)?.standing).toBe("better");
	expect(read(false, 0.9875, threads)?.standing).toBe("no clear difference");
	expect(read(true, 0.95, threads)?.standing).toBe("worse");
	const strict = read(true, 0.9875, threads);
	expect(strict?.standing).toBe("worse");
	// the interval shown is the one that says so
	expect(strict?.difference?.high).toBeLessThan(0);
	// one drawn before stays as it was read
	expect(read(true, 0.9875)?.standing).toBe("no clear difference");
});
