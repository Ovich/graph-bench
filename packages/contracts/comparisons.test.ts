import { expect, test } from "bun:test";
import {
	type ComparedPair,
	caseResultOf,
	casesOutOf,
	type PairResult,
	pairsByCase,
	worseFirst,
	criteriaDiffering,
} from "./comparisons";

const pair = (
	n: number,
	of: string,
	nth: number,
	result: PairResult | undefined,
	grades?: [number, number],
): ComparedPair =>
	({
		n,
		case: of,
		nth,
		of: 3,
		...(result ? { result } : {}),
		first: "a",
		a: { grade: grades?.[0] },
		b: { grade: grades?.[1] },
	}) as ComparedPair;

test("pairs by case: each case's W·L·T, its mean grade apart, and the worse case first", () => {
	const cases = pairsByCase([
		pair(1, "good", 2, "won", [8, 6]),
		pair(2, "bad", 1, "lost", [5, 7]),
		pair(3, "good", 1, "tied", [7, 7]),
		pair(4, "bad", 2, "lost", [6, 7]),
		pair(5, "even", 1, "tied"),
		pair(6, "open", 1, undefined),
	]).sort(worseFirst);
	expect(cases.map((each) => each.case)).toEqual([
		"bad",
		"even",
		"good",
		"open",
	]);
	const [bad, even, good, open] = cases;
	expect(bad).toMatchObject({ won: 0, lost: 2, tied: 0, apart: -1.5 });
	expect(good?.pairs.map((each) => each.nth)).toEqual([1, 2]);
	expect(good?.apart).toBe(1);
	expect(even?.apart).toBeUndefined();
	expect(
		[bad, even, good, open].map((each) => each && caseResultOf(each)),
	).toEqual(["lost", "tied", "won", undefined]);
});

test("the cases a verdict is out of: the shared ones, or a fresh comparison's own", () => {
	const numbers = (cases: number) => ({ numbers: { cases } }) as never;
	const said = (cases: number, casesShared: number, casesFresh?: number) =>
		casesOutOf({
			...(numbers(cases) as object),
			casesShared,
			...(casesFresh === undefined ? {} : { casesFresh }),
		} as never);
	expect(said(20, 21)).toBe("20 of 21 cases");
	expect(said(21, 21)).toBeUndefined();
	expect(said(8, 30, 9)).toBe("8 of 9 fresh cases");
	expect(said(9, 30, 9)).toBe("9 fresh cases");
});

test("criteriaDiffering names the criteria whose grades differ", () => {
	expect(
		criteriaDiffering({
			a: { grades: { true: 8, specific: 8, flows: 7 } },
			b: { grades: { true: 8, specific: 6, flows: 6 } },
		})?.words,
	).toBe("specific 8 vs 6, flows 7 vs 6");
	expect(
		criteriaDiffering({ a: { grades: { x: 5 } }, b: { grades: { x: 5 } } })
			?.words,
	).toBe("same on every criterion");
	expect(criteriaDiffering({ a: {}, b: {} })).toBeUndefined();
});
