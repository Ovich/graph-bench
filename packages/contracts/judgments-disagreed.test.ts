// T146: a pair whose two judgments disagreed, in the one set of words the CLI and the page say; which order said which is
// left out (the person: it is not important).
import { expect, test } from "bun:test";
import {
	disagreedCountOf,
	disagreedCountWords,
	disagreedPicksOf,
	disagreedWordsOf,
	type PairRow,
} from "./comparison-detail";

const pick = (bFirst: number, bSecond: number) => ({
	reading: "kind",
	grader: "pairwise" as const,
	bShare: (bFirst + bSecond) / 2,
	...(bFirst === bSecond ? {} : { ordersDisagree: true as const }),
	orders: { bFirst, bSecond },
});

const rowOf = (id: string, reading: PairRow["readings"][number]): PairRow => ({
	id,
	case: id,
	readings: [reading],
});

test("a pair's two picks, named the same whichever order said which", () => {
	expect(disagreedPicksOf(pick(1, 0.5), "original", "v2")).toEqual([
		"v2 better",
		"same",
	]);
	expect(disagreedWordsOf(pick(1, 0.5), "original", "v2")).toBe(
		"judges disagree: v2 better and same",
	);
	expect(disagreedWordsOf(pick(0.5, 1), "original", "v2")).toBe(
		"judges disagree: v2 better and same",
	);
	expect(disagreedWordsOf(pick(1, 0), "original", "v2")).toBe(
		"judges disagree: original better and v2 better",
	);
	expect(disagreedWordsOf(pick(0, 1), "original", "v2")).toBe(
		"judges disagree: original better and v2 better",
	);
	// the judgments agreeing: nothing to say
	expect(disagreedWordsOf(pick(1, 1), "original", "v2")).toBeUndefined();
});

test("without each order's share, the two picks read from the pair's share alone", () => {
	const fromShare = (bShare: number) => ({
		reading: "kind",
		grader: "pairwise" as const,
		bShare,
		ordersDisagree: true as const,
	});
	expect(disagreedWordsOf(fromShare(0.5), "original", "v2")).toBe(
		"judges disagree: original better and v2 better",
	);
	expect(disagreedWordsOf(fromShare(0.75), "original", "v2")).toBe(
		"judges disagree: v2 better and same",
	);
	expect(disagreedWordsOf(fromShare(0.25), "original", "v2")).toBe(
		"judges disagree: original better and same",
	);
	// one judgment alone: nothing to say
	expect(disagreedWordsOf({ bShare: 1 }, "original", "v2")).toBeUndefined();
});

test("a question's count: the pairs whose two judgments disagreed, of those judged twice", () => {
	const rows = [
		rowOf("p1", pick(1, 0.5)),
		rowOf("p2", pick(1, 1)),
		rowOf("p3", pick(0, 1)),
		rowOf("p4", { reading: "kind", grader: "pairwise", pending: true }),
		rowOf("p5", { reading: "facts", grader: "single", a: 3, b: 4 }),
	];
	expect(disagreedCountOf(rows, "kind")).toEqual({ disagreed: 2, of: 3 });
	expect(disagreedCountWords(disagreedCountOf(rows, "kind"))).toBe(
		"judges disagree on 2 of 3 comparisons",
	);
	// none disagreed: the line stays as it was
	expect(disagreedCountWords({ disagreed: 0, of: 3 })).toBeUndefined();
	// a question not judged twice has none
	expect(disagreedCountWords(disagreedCountOf(rows, "facts"))).toBeUndefined();
});
