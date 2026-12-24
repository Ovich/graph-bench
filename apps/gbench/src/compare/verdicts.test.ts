// Cases of one thread count as one in a verdict and for the fewest it needs; what a guardrail says; which bar is read.
import { expect, test } from "bun:test";
import { fewWordsOf } from "@graph-bench/contracts";
import type { ComparisonSetup } from "../records";
import { verdictsOf } from "./verdicts";

/** `cases` cases of one check: all fail on `a` and pass on `b`, but `lost`, the other way round. */
const readOf = (
	cases: number,
	more: Partial<ComparisonSetup> = {},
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
		rubric: 1,
		confidence: 0.95,
		tried: 1,
		threads: Object.fromEntries(names.map((name) => [name, name])),
		criteria: [
			{
				name: "length",
				asks: "Short?",
				grader: "programmatic",
				nodes: ["reply"],
				guardrail: true,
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
		readTexts: [],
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
	expect(readOf(12, { threads: threadsOf(12, 4) })).toMatchObject({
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
	const lopsided = readOf(12, { threads }, [0, 1, 2, 3, 4, 5, 6]);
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
	const { low, high } = readOf(2)?.difference ?? {};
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
	expect(readOf(6, {}, down)?.guardrail).toBe("breached");
	expect(readOf(12, { threads: one }, down)?.guardrail).toBe("drop not clear");
});

test("a guardrail says what was seen, never that nothing changed: no drop, so many down, or that it cannot break", () => {
	const guard = (cases: number, down: number[], same = false) => {
		const read = readOf(cases, {}, down, same);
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
	expect(readOf(10, {}, [0, 3, 7], true)?.failsNow).toEqual(
		["c0", "c3", "c7"].map((of) => ({ case: of, before: "1/1", now: "0/1" })),
	);
	expect(readOf(10)).not.toHaveProperty("failsNow");
});

test("five cases are too few, whatever they say", () => {
	expect(readOf(5)).toMatchObject({ standing: "too few cases", needed: 6 });
});

test("worse is read at 95 % whatever the bar, better at the bar: judging again washes neither way", () => {
	// 8 cases, 4 of them down (or up), 4 even: past 95 %, not past 98.75 %
	const read = (down: boolean, confidence: number) => {
		const names = Array.from({ length: 8 }, (_, at) => `c${at}`);
		const [verdict] = verdictsOf(
			{
				experiment: 1,
				a: "original",
				b: "v2",
				selfCheck: false,
				confidence,
				criteria: [
					{ name: "kind", asks: "?", grader: "single", nodes: ["reply"] },
				],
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
				threads: Object.fromEntries(names.map((name) => [name, name])),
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
	expect(read(false, 0.95)?.standing).toBe("better");
	expect(read(false, 0.9875)?.standing).toBe("no clear difference");
	expect(read(true, 0.95)?.standing).toBe("worse");
	const strict = read(true, 0.9875);
	expect(strict?.standing).toBe("worse");
	// the interval shown is the one that says so
	expect(strict?.difference?.high).toBeLessThan(0);
});

/** Cases of a pairwise question, each of `replays` pairs: `lost` of them the original's, the rest the version's. */
const pairwiseOf = (
	cases: Record<string, { replays: number; lost: number }>,
	picked: string[] = [],
	threads: Record<string, string> = Object.fromEntries(
		Object.keys(cases).map((of) => [of, of]),
	),
) => {
	const pairs = Object.entries(cases).flatMap(([of, { replays, lost }]) =>
		Array.from({ length: replays }, (_, k) => ({
			id: `${of}-${k}`,
			case: of,
			a: `a-${of}-${k}`,
			b: `b-${of}-${k}`,
			isLost: k < lost,
		})),
	);
	const [verdict] = verdictsOf(
		{
			experiment: 1,
			a: "original",
			b: "v1",
			selfCheck: false,
			rubric: 1,
			confidence: 0.95,
			threads,
			...(picked.length ? { picked } : {}),
			criteria: [
				{ name: "tone", asks: "Warmer?", grader: "pairwise", nodes: ["r"] },
			],
			pairs,
			files: [
				{
					grader: "pairwise",
					path: "f.txt",
					answers: "f.jsonl",
					reading: "tone",
					items: pairs.map(({ id }) => ({ id, pair: id, first: "a" })),
				},
			],
			leftOut: [],
			checksFailed: [],
		} as unknown as ComparisonSetup,
		pairs.map(({ id, isLost }) => ({
			from: "f.jsonl",
			item: id,
			reading: "tone",
			value: Number(isLost),
		})),
	);
	return verdict;
};
const won = { replays: 3, lost: 0 };
const caseWon = (at: number) => [`c${at}`, won] as const;

test("under six conversations a question says how its replays went; from the sixth, its interval's word, the counts beside", () => {
	const five = pairwiseOf({
		...Object.fromEntries([0, 1, 2, 3].map(caseWon)),
		c4: { replays: 3, lost: 1 },
	});
	expect(five).toMatchObject({
		n: 5,
		standing: "too few cases",
		went: { better: 14, same: 0, worse: 1 },
	});
	expect(fewWordsOf(five as NonNullable<typeof five>)).toBe(
		"worse 1 · same 0 · better 14 · 15 replays",
	);
	const six = pairwiseOf(Object.fromEntries([0, 1, 2, 3, 4, 5].map(caseWon)));
	expect(six).toMatchObject({
		n: 6,
		standing: "better",
		went: { better: 18, same: 0, worse: 0 },
	});
});

test("picked cases count as any other, each replay by its own way: no number falls as cases are added, every sum is the replays judged", () => {
	// JOBAPP's v3: two picked ones first, then six more; no case goes one way with all its replays
	const picked = { p1: { replays: 3, lost: 1 }, p2: { replays: 3, lost: 1 } };
	const more = {
		c1: { replays: 3, lost: 2 },
		c2: { replays: 3, lost: 2 },
		c3: { replays: 3, lost: 1 },
		c4: won,
		c5: won,
		c6: { replays: 3, lost: 2 },
	};
	const names = Object.keys(picked);
	const looks = [2, 3, 5, 8].map((count) =>
		pairwiseOf(
			Object.fromEntries(
				Object.entries({ ...picked, ...more }).slice(0, count),
			),
			names,
		),
	);
	expect(looks.map((each) => each?.went)).toEqual([
		{ better: 4, same: 0, worse: 2 },
		{ better: 5, same: 0, worse: 4 },
		{ better: 8, same: 0, worse: 7 },
		{ better: 15, same: 0, worse: 9 },
	]);
	expect(looks.map((each) => each?.n)).toEqual([2, 3, 5, 8]);
	const last = looks.at(-1);
	expect(last).toMatchObject({ cases: 8, moved: { up: 5, down: 3 } });
	expect(last?.deltas.map((each) => each.case)).toContain("p1");
	// a record from before says them picked, and reads as one that doesn't
	expect(last).toEqual(pairwiseOf({ ...picked, ...more }));
	expect(last).not.toContainAnyKeys(["picked", "replays"]);
});

test("two picked cases of one conversation count as one, their replays all in", () => {
	const threads = { p1: "one", p2: "one", c1: "two" };
	const cases = {
		p1: won,
		p2: { replays: 3, lost: 2 },
		c1: { replays: 2, lost: 1 },
	};
	expect(pairwiseOf(cases, ["p1", "p2"], threads)).toMatchObject({
		n: 2,
		cases: 3,
		moved: { up: 1, down: 0 },
		went: { better: 5, same: 0, worse: 3 },
	});
});

test("the original against itself: how often a yes or no question holds, over the outputs judged", () => {
	const names = Array.from({ length: 12 }, (_, at) => `c${at}`);
	const [verdict] = verdictsOf(
		{
			experiment: 1,
			a: "original",
			b: "original",
			selfCheck: true,
			rubric: 1,
			confidence: 0.95,
			threads: Object.fromEntries(names.map((of) => [of, of])),
			criteria: [
				{ name: "facts", asks: "Kept?", grader: "yes or no", nodes: ["r"] },
			],
			pairs: names.map((of) => ({
				id: `p-${of}`,
				case: of,
				a: `${of}/1`,
				b: `${of}/2`,
			})),
			files: [
				{
					grader: "single",
					path: "f.txt",
					answers: "f.jsonl",
					reading: "facts",
					items: names.flatMap((of) =>
						[1, 2].map((k) => ({ id: `${of}/${k}`, samples: [`${of}/${k}`] })),
					),
				},
			],
			leftOut: [],
			checksFailed: [],
		} as unknown as ComparisonSetup,
		names.flatMap((of, at) =>
			[1, 2].map((k) => ({
				from: "f.jsonl",
				item: `${of}/${k}`,
				reading: "facts",
				value: Number(at < 8),
			})),
		),
	);
	expect(verdict?.yes).toEqual({ count: 16, of: 24 });
});

test("V6-2: the interval in the contracts' score unit, with a real minus", async () => {
	const { scoreRangeWordsOf } = await import("@graph-bench/contracts");
	expect(
		scoreRangeWordsOf({
			grader: "single",
			difference: { value: 0, low: -0.43, high: 0.43 },
		}),
	).toBe("score 0, interval −11 to +11");
});

test("C3-2-13: a verdict counts the cases where the version's outputs are identical to the original's, whatever the grader", () => {
	const names = Array.from({ length: 6 }, (_, at) => `c${at}`);
	const base = {
		experiment: 1,
		a: "original",
		b: "v2",
		selfCheck: false,
		rubric: 1,
		confidence: 0.95,
		tried: 1,
		threads: Object.fromEntries(names.map((name) => [name, name])),
		folder: "",
		pairs: names.map((of, at) => ({
			id: `p${at}`,
			case: of,
			a: `a${at}`,
			b: `b${at}`,
		})),
		leftOut: [],
		checksFailed: [],
		readTexts: [],
	};
	// pairwise: 4 pairs settled as the same output on both sides, 2 never answered
	const [pairwise] = verdictsOf(
		{
			...base,
			criteria: [
				{ name: "facts", asks: "Facts?", grader: "pairwise", nodes: ["r"] },
			],
			files: [],
		} as unknown as ComparisonSetup,
		[0, 1, 2, 3].map((at) => ({
			from: "settled",
			item: `p${at}`,
			reading: "facts",
			value: 0.5,
		})),
	);
	expect(pairwise?.identicalCases).toEqual({ count: 4, of: 6 });
	// single: each case's two outputs read as one reply, so graded alike on every case
	const [single] = verdictsOf(
		{
			...base,
			criteria: [
				{ name: "tone", asks: "Tone?", grader: "single", nodes: ["r"] },
			],
			files: [
				{
					grader: "single",
					path: "f",
					answers: "f.answers",
					reading: "tone",
					items: names.map((_, at) => ({
						id: `i${at}`,
						samples: [`a${at}`, `b${at}`],
					})),
				},
			],
		} as unknown as ComparisonSetup,
		names.map((_, at) => ({
			from: "f.answers",
			item: `i${at}`,
			reading: "tone",
			value: 3,
		})),
	);
	expect(single?.identicalCases).toEqual({ count: 6, of: 6 });
	// none identical: no count
	const [differ] = verdictsOf(
		{
			...base,
			criteria: [
				{ name: "facts", asks: "Facts?", grader: "pairwise", nodes: ["r"] },
			],
			files: [],
		} as unknown as ComparisonSetup,
		[],
	);
	expect(differ?.identicalCases).toBeUndefined();
});
