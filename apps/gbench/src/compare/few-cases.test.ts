// The interval always shows, whatever the number of cases: with one judged it covers the whole scale, from two it is as
// computed, cut at the scale's ends, and its word is the interval's by one rule. The noise band from two.
import { expect, test } from "bun:test";
import {
	type CriterionGrader,
	type CriterionVerdict,
	scoreRangeWordsOf,
	spreadWordsOf,
} from "@graph-bench/contracts";
import type { ComparisonSetup, JudgementRecord } from "../records";
import { besideSpread, verdictsOf } from "./reading/verdicts";

type Went = "better" | "same" | "worse";
/** What the first version's sample and the second's come to, 0 or 1. */
const SIDES: Record<Went, [number, number]> = {
	better: [0, 1],
	same: [1, 1],
	worse: [1, 0],
};

const setupOf = (
	cases: readonly (readonly Went[])[],
	grader: CriterionGrader,
	more: Partial<ComparisonSetup> = {},
) =>
	({
		experiment: 1,
		a: "original",
		b: "v1",
		selfCheck: false,
		rubric: 1,
		confidence: 0.95,
		tried: 1,
		threads: Object.fromEntries(cases.map((_, at) => [`c${at}`, `c${at}`])),
		criteria: [{ name: "goal", asks: "Better?", grader, nodes: ["reply"] }],
		folder: "",
		pairs: cases.flatMap((replays, at) =>
			replays.map((_, k) => ({
				id: `p${at}-${k}`,
				case: `c${at}`,
				a: `a${at}-${k}`,
				b: `b${at}-${k}`,
			})),
		),
		files: [],
		leftOut: [],
		checksFailed: [],
		readTexts: [],
		...more,
	}) as unknown as ComparisonSetup;

/** Each case's replays, answered by a check. */
function checked(
	cases: readonly (readonly Went[])[],
	more: Partial<ComparisonSetup> = {},
): CriterionVerdict {
	const setup = setupOf(cases, "programmatic", more);
	const [verdict] = verdictsOf(
		setup,
		cases.flatMap((replays, at) =>
			replays.flatMap((went, k) =>
				SIDES[went].map((value, side) => ({
					from: "checks",
					item: `${side ? "b" : "a"}${at}-${k}`,
					reading: "goal",
					value,
				})),
			),
		) as JudgementRecord[],
	);
	return verdict as CriterionVerdict;
}

/** Every pair the same output on both sides: settled without a judge. */
function identical(count: number): CriterionVerdict {
	const cases = Array.from({ length: count }, () => ["same"] as const);
	const [verdict] = verdictsOf(
		setupOf(cases, "pairwise"),
		cases.map((_, at) => ({
			from: "settled",
			item: `p${at}-0`,
			reading: "goal",
			value: 0.5,
		})) as JudgementRecord[],
	);
	return verdict as CriterionVerdict;
}

const allBetter = (count: number) =>
	checked(Array.from({ length: count }, () => ["better"] as const));

test("every case won: one gives the whole scale, and so do two; three, then six, as computed from the floored spread", () => {
	const said = [1, 2, 3, 6].map((count) => scoreRangeWordsOf(allBetter(count)));
	expect(said).toEqual([
		"score +100, interval −100 to +100",
		"score +100, interval −100 to +100",
		"score +100, interval −43 to +100",
		"score +100, interval +57 to +100",
	]);
});

test("16 cases of three replays: eight better by one replay each, five, none", () => {
	const saidOn = (better: number) => {
		const verdict = checked(
			Array.from({ length: 16 }, (_, at): Went[] =>
				at < better ? ["better", "same", "same"] : ["same", "same", "same"],
			),
		);
		return [verdict.standing, scoreRangeWordsOf(verdict)];
	};
	expect(saidOn(8)).toEqual(["better", "score +17, interval +3 to +30"]);
	expect(saidOn(5)).toEqual([
		"no clear difference",
		"score +10, interval −3 to +24",
	]);
	expect(saidOn(0)).toEqual([
		"no clear difference",
		"score 0, interval −13 to +13",
	]);
});

test("one case: its bounds are numbers, in JSON too; the word is the interval's, on any number of cases", () => {
	const one = allBetter(1);
	expect(JSON.parse(JSON.stringify(one.difference))).toEqual({
		value: 1,
		low: -1,
		high: 1,
	});
	const standingsOf = (went: Went) =>
		[1, 2, 3, 4, 6].map(
			(count) => checked(Array.from({ length: count }, () => [went])).standing,
		);
	const open = "no clear difference" as const;
	expect(standingsOf("better")).toEqual([open, open, open, "better", "better"]);
	expect(standingsOf("worse")).toEqual([open, open, open, "worse", "worse"]);
});

test("every output identical: its point at none and an interval like any other, its word kept", () => {
	expect(identical(1)).toMatchObject({
		standing: "tied",
		winRate: { value: 0.5, low: 0, high: 1 },
	});
	const six = identical(6);
	expect(six.standing).toBe("tied");
	const { value, low, high } = six.winRate ?? { value: 0, low: 0, high: 0 };
	expect(value).toBe(0.5);
	expect(low).toBeGreaterThan(0.2);
	expect(low).toBeLessThan(0.3);
	expect(high).toBeCloseTo(1 - low, 10);
});

test("six picked cases, 18 replays: the mean of the cases, an interval, and how each replay went", () => {
	const cases: Went[][] = [
		["better", "better", "better"],
		["better", "better", "same"],
		["better", "better", "same"],
		["better", "better", "worse"],
		["better", "better", "worse"],
		["better", "same", "worse"],
	];
	const picked = cases.map((_, at) => `c${at}`);
	const verdict = checked(cases, { picked });
	expect(verdict).toMatchObject({
		n: 6,
		cases: 6,
		went: { better: 12, same: 3, worse: 3 },
		standing: "better",
	});
	expect(scoreRangeWordsOf(verdict)).toBe("score +50, interval +7 to +93");
});

test("the noise band: from two cases judged against themselves; one says nothing of how far others move", () => {
	const bandOn = (count: number) => {
		const cases = Array.from({ length: count }, () => ["same"] as const);
		const its = {
			b: "original",
			selfCheck: true,
			picked: cases.map((_, at) => `c${at}`),
		};
		const [verdict] = besideSpread(
			[allBetter(count)],
			{
				setup: setupOf(cases, "programmatic", its),
				verdicts: [checked(cases, its)],
			},
			1,
			new Set(its.picked),
		);
		return verdict && spreadWordsOf(verdict);
	};
	expect(bandOn(1)).toBeUndefined();
	expect(bandOn(2)).toBe("the original against itself −100 to +100");
	expect(bandOn(6)).toBe("the original against itself −43 to +43");
});
