// The person's calibration of the graders, per criterion (criterion-verdicts#D4–D8): the draw, the agreement, the trust
// bar, the verification on fresh pairs, the reasons it is due again, and the skip. Records held in memory.
import { expect, test } from "bun:test";
import type {
	CalibrationLabel,
	CalibrationSet,
	Rubric,
} from "@graph-bench/contracts";
import type { ExperimentContext } from "../experiment";
import type {
	CalibrationRecord,
	ComparisonRecord,
	ExperimentRecord,
	PairRecord,
} from "../records";
import { agreementLine } from "./calibrate-verb";
import {
	agreement,
	asShownSides,
	disagreementsOf,
	draw,
	kappaNaOf,
	kappaOf,
	label,
	needsRecalibration,
	skip,
	standingOf,
	trustOf,
	verify,
} from "./calibration";

const RUBRIC: Rubric = {
	n: 1,
	criteria: [
		{
			name: "clear",
			asks: "Is it understood at a glance?",
			grader: "pairwise",
		},
		{ name: "plain", asks: "Is it in plain words?", grader: "pairwise" },
	],
	at: "2026-12-17T00:00:00Z",
};

const side = (variant: string) =>
	({ variant, n: 1, text: `${variant} reply` }) as PairRecord["a"];

/** Pair `n`: graded so the grader picks `a` on clear and plain; `close` grades them within 1, where the judges split. */
const pairOf = (n: number, close: boolean): PairRecord => ({
	n,
	blindId: `p-${n}`,
	case: `c${n}`,
	a: side("v"),
	b: side("o"),
	first: "a",
	file: 1,
	grades: close
		? { a: { clear: 7, plain: 7 }, b: { clear: 6, plain: 6 } }
		: { a: { clear: 9, plain: 9 }, b: { clear: 3, plain: 3 } },
});

/** An experiment with `count` baseline pairs, half of them close calls, and one comparison of two versions. */
function benchOf(count = 80) {
	const experiment = {
		id: 1,
		state: "agreed",
		rubrics: [],
	} as unknown as ExperimentRecord;
	const comparison = (id: number, a: string, b: string): ComparisonRecord =>
		({
			id,
			experiment: 1,
			a,
			b,
			at: "",
			ended: "x",
			setup: { rubric: 1, facts: {} },
		}) as unknown as ComparisonRecord;
	const comparisons = [
		comparison(1, "v1", "original"),
		comparison(2, "v1", "v2"),
	];
	const pairs = new Map<number, PairRecord[]>([
		[1, Array.from({ length: count }, (_, at) => pairOf(at + 1, at % 2 === 0))],
		[2, Array.from({ length: 10 }, (_, at) => pairOf(at + 1, false))],
	]);
	const held: CalibrationRecord[] = [];
	let clock = 0;
	const context = {
		clock: () => new Date(),
		records: {
			experiments: { current: () => experiment, get: () => experiment },
			labs: { get: (name: string) => ({ name }), tagged: () => [] },
			comparisons: {
				of: () => comparisons,
				get: (id: number) => comparisons.find((each) => each.id === id),
				pairsOf: (id: number) => pairs.get(id) ?? [],
			},
			calibrations: {
				of: () => held.map((each) => structuredClone(each)),
				add: (_: number, kind: string, body: object) => {
					clock += 1;
					held.push({
						...body,
						n: clock,
						experiment: 1,
						kind,
						at: `t${clock}`,
					} as CalibrationRecord);
					return clock;
				},
				label: (
					n: number,
					id: string,
					criterion: string,
					pick: CalibrationLabel,
				) => {
					const set = held.find((each) => each.n === n) as CalibrationSet;
					const pair = set.pairs.find((each) => each.id === id);
					if (pair) pair.labels[criterion] = pick;
				},
			},
		},
	} as unknown as ExperimentContext;
	return { context, experiment, held };
}

/** Every pair labelled: as the grader on the first `agree`, the other side on the rest. */
function labelled(
	context: ExperimentContext,
	set: CalibrationSet,
	agree: number,
	criteria = set.criteria,
) {
	for (const [at, pair] of set.pairs.entries())
		for (const criterion of criteria) {
			const graderSide = pair.first === "a" ? "A" : "B";
			const pick: CalibrationLabel =
				at < agree ? graderSide : graderSide === "A" ? "B" : "A";
			label(context, set, pair.id, criterion, pick);
		}
}

const drawn = (context: ExperimentContext) =>
	draw(context, RUBRIC) as CalibrationSet;

test("draw: 30 baseline pairs, 15 by lot and 15 where the judges split, marked; never a pair of two versions", () => {
	const { context } = benchOf();
	const set = drawn(context);
	expect(set.pairs).toHaveLength(30);
	expect(set.pairs.filter(({ half }) => half === "split")).toHaveLength(15);
	expect(set.pairs.filter(({ half }) => half === "random")).toHaveLength(15);
	expect(new Set(set.pairs.map(({ comparison }) => comparison))).toEqual(
		new Set([1]),
	);
	// split pairs are the close calls (odd n here)
	for (const pair of set.pairs.filter(({ half }) => half === "split"))
		expect(pair.n % 2).toBe(1);
	expect(set.criteria).toEqual(["clear", "plain"]);
});

test("κ and agreement without ties on a known table; the confusion counts", () => {
	// person and grader: 20 agree (10 A, 10 B), 5 person tie vs grader A, 5 person B vs grader A
	const both = [
		...Array.from({ length: 10 }, () => ({ person: "A", grader: "A" })),
		...Array.from({ length: 10 }, () => ({ person: "B", grader: "B" })),
		...Array.from({ length: 5 }, () => ({ person: "tie", grader: "A" })),
		...Array.from({ length: 5 }, () => ({ person: "B", grader: "A" })),
	].map((each) => ({ ...each, half: "random" })) as Parameters<
		typeof kappaOf
	>[0];
	// observed 20/30; chance: person A 10/30·grader A 20/30 + B 15/30·10/30 + tie 5/30·0 = 0.2222 + 0.1667 = 0.3889
	expect(kappaOf(both)).toBeCloseTo((2 / 3 - 0.388889) / (1 - 0.388889), 4);
	const { context } = benchOf();
	const set = drawn(context);
	labelled(context, set, 24);
	const [now] = agreement(
		context,
		context.records.calibrations.of(1)[0] as CalibrationSet,
	);
	expect(now?.n).toBe(30);
	expect(now?.agreement).toBeCloseTo(0.8, 5);
	expect(now?.agreementNoTies).toBeCloseTo(0.8, 5);
	expect((now?.confusion.A.A ?? 0) + (now?.confusion.B.B ?? 0)).toBe(24);
	expect(now?.kappaCi[0]).toBeLessThanOrEqual(now?.kappa ?? 0);
	expect(now?.kappaCi[1]).toBeGreaterThanOrEqual(now?.kappa ?? 1);
	expect((now?.half.random.n ?? 0) + (now?.half.split.n ?? 0)).toBe(30);
});

test("trust at the 0.6 bar: trusted at κ 0.6 and over, not trusted under, not calibrated before", () => {
	const { context, experiment } = benchOf();
	expect(trustOf(context, experiment, RUBRIC, "clear")).toBe("not calibrated");
	const set = drawn(context);
	// all agree: κ 1
	labelled(context, set, 30);
	expect(trustOf(context, experiment, RUBRIC, "clear")).toBe("trusted");
	const { context: other, experiment: held } = benchOf();
	const low = drawn(other);
	labelled(other, low, 18);
	const [row] = agreement(
		other,
		other.records.calibrations.of(1)[0] as CalibrationSet,
	);
	expect(row?.kappa).toBeLessThan(0.6);
	expect(trustOf(other, held, RUBRIC, "clear")).toBe("not trusted");
});

test("verify draws 20 pairs on one criterion, none labelled before", () => {
	const { context } = benchOf();
	const first = drawn(context);
	labelled(context, first, 30);
	// a rubric fix on clear (its baseline pairs judged under it): only a criterion due again is verified
	const fixed: Rubric = {
		...RUBRIC,
		criteria: RUBRIC.criteria.map((each) =>
			each.name === "clear" ? { ...each, asks: "One idea a line?" } : each,
		),
	};
	expect(verify(context, RUBRIC, "clear")).toMatchObject({
		refused: expect.stringContaining("not due"),
	});
	const again = verify(context, fixed, "clear") as CalibrationSet;
	expect(again.kind).toBe("verify");
	expect(again.criteria).toEqual(["clear"]);
	expect(again.pairs).toHaveLength(20);
	const seen = new Set(first.pairs.map(({ n }) => n));
	expect(again.pairs.some(({ n }) => seen.has(n))).toBe(false);
	expect(verify(context, RUBRIC, "no such")).toMatchObject({
		refused: expect.any(String),
	});
});

test("needsRecalibration: on a rubric change, a judge-model change and a brief change; not before any draw", () => {
	const { context } = benchOf();
	expect(needsRecalibration(context, RUBRIC)).toBeUndefined();
	const set = draw(context, RUBRIC, "opus") as CalibrationSet;
	labelled(context, set, 30);
	expect(needsRecalibration(context, RUBRIC, "opus")).toBeUndefined();
	const fixed: Rubric = {
		...RUBRIC,
		n: 2,
		criteria: [
			{ name: "clear", asks: "One idea a line?", grader: "pairwise" },
			RUBRIC.criteria[1] as Rubric["criteria"][number],
		],
	};
	expect(needsRecalibration(context, fixed)).toContain(
		"clear not calibrated under rubric 2",
	);
	expect(needsRecalibration(context, RUBRIC, "sonnet")).toContain(
		"judge model changed",
	);
	expect(
		needsRecalibration(context, { ...RUBRIC, judge: "coach@3f2a" }),
	).toContain("judge brief changed");
});

test("skip records the person's words; the rubric stays not calibrated", () => {
	const { context, experiment, held } = benchOf();
	expect(skip(context, RUBRIC, "  ")).toMatchObject({
		refused: expect.any(String),
	});
	const skipped = skip(
		context,
		RUBRIC,
		"skip it, I trust these graders for now",
	);
	expect(skipped).toMatchObject({
		kind: "skip",
		words: "skip it, I trust these graders for now",
	});
	expect(held.at(-1)?.kind).toBe("skip");
	expect(standingOf(context, experiment).skipped?.words).toBe(
		"skip it, I trust these graders for now",
	);
	expect(trustOf(context, experiment, RUBRIC, "clear")).toBe("not calibrated");
});

test("the draw takes tuning cases only: a test-set case is never drawn nor shown as a disagreement (v2-F2)", () => {
	const { context, experiment } = benchOf(40);
	const before = drawn(context);
	labelled(context, before, 0);
	// the test set named after that draw: its pairs drop out of what is shown
	(experiment as unknown as { mandate: object }).mandate = {
		cases: { testOf: "c2" },
	};
	const shown = disagreementsOf(context, before, "clear");
	expect(shown.some(({ pair }) => pair.n === 2)).toBe(false);
	const reworded: Rubric = {
		...RUBRIC,
		criteria: RUBRIC.criteria.map((each) =>
			each.name === "clear" ? { ...each, asks: "One idea a line?" } : each,
		),
	};
	const again = verify(context, reworded, "clear") as CalibrationSet;
	expect(again.pairs.some(({ n }) => n === 2)).toBe(false);
	const { context: fresh, experiment: named } = benchOf(40);
	(named as unknown as { mandate: object }).mandate = {
		cases: { testOf: "c4" },
	};
	for (let at = 0; at < 3; at += 1) {
		const set = draw(fresh, RUBRIC);
		if ("refused" in set) break;
		expect(set.pairs.some(({ n }) => n === 4)).toBe(false);
		labelled(fresh, set, 30);
	}
});

test("a skip closes the draw open before it (v2-F4)", () => {
	const { context, experiment } = benchOf();
	drawn(context);
	expect(standingOf(context, experiment).open).toBeDefined();
	skip(context, RUBRIC, "not now");
	expect(standingOf(context, experiment).open).toBeUndefined();
	expect(standingOf(context, experiment).skipped?.words).toBe("not now");
});

test("κ with no non-tie pick of the grader reads n/a; every line carries the same fields (v2-F9)", () => {
	const row = {
		criterion: "clear",
		n: 30,
		agreement: 0.5,
		kappa: 0,
		kappaCi: [0, 0] as [number, number],
		confusion: {
			A: { A: 0, tie: 10, B: 0 },
			tie: { A: 0, tie: 15, B: 0 },
			B: { A: 0, tie: 5, B: 0 },
		},
		half: {
			random: { n: 15, agreement: 0.5, kappa: 0 },
			split: { n: 15, agreement: 0.5, kappa: 0 },
		},
		trust: "not trusted" as const,
		kappaNa: "the grader gave no non-tie pick",
	};
	expect(agreementLine(row)).toBe(
		"clear  κ n/a: the grader gave no non-tie pick · 50 % · n/a without ties · 30 pairs · not trusted",
	);
	const { kappaNa: _, ...told } = row;
	const picked = {
		...told,
		agreementNoTies: 0.75,
		kappa: 0.4,
		kappaCi: [0.1, 0.6] as [number, number],
		confusion: { ...row.confusion, A: { A: 6, tie: 2, B: 2 } },
	};
	expect(agreementLine(picked)).toBe(
		"clear  κ 0.40 (0.10–0.60) · 50 % · 75 % without ties · 30 pairs · not trusted",
	);
	expect(agreementLine(row).split(" · ")).toHaveLength(
		agreementLine(picked).split(" · ").length,
	);
});

test("κ n/a with why when one side gives a single label: never 0.00 (0.00–0.00) (v2-F9)", () => {
	const of = (pairs: [string, string][]) =>
		pairs.map(([person, grader]) => ({
			person,
			grader,
			half: "random",
		})) as Parameters<typeof kappaNaOf>[0];
	expect(
		kappaNaOf(
			of([
				["A", "A"],
				["B", "A"],
				["tie", "A"],
			]),
		),
	).toBe("the grader picked A every time");
	expect(
		kappaNaOf(
			of([
				["A", "tie"],
				["B", "tie"],
			]),
		),
	).toBe("the grader gave no non-tie pick");
	expect(
		kappaNaOf(
			of([
				["tie", "A"],
				["tie", "B"],
			]),
		),
	).toBe("the person labelled tie every time");
	expect(
		kappaNaOf(
			of([
				["A", "A"],
				["B", "B"],
			]),
		),
	).toBeUndefined();
	const { context } = benchOf();
	const set = drawn(context);
	labelled(context, set, 15);
	const [row] = agreement(
		context,
		context.records.calibrations.of(1)[0] as CalibrationSet,
	);
	expect(row?.kappaNa).toBeUndefined();
});

test("the grader's why names the sides as the person saw them, A and B, never 1 and 2 (v1-F4)", () => {
	expect(asShownSides("1: dangling line; 2: shorter", true)).toBe(
		"A: dangling line; B: shorter",
	);
	expect(asShownSides("1: dangling line; 2: shorter", false)).toBe(
		"B: dangling line; A: shorter",
	);
	expect(asShownSides("reply 2 is plainer, cut 12 words", true)).toBe(
		"reply B is plainer, cut 12 words",
	);
	expect(asShownSides("1 and 2 keep the same dates as 2.", false)).toBe(
		"B and A keep the same dates as A.",
	);
});
