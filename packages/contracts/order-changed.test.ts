// T146: what the order the outputs were shown in did to the judges' picks, in the one set of words the CLI and the page say.
import { expect, test } from "bun:test";
import {
	orderChangedOf,
	orderChangedWords,
	orderPicksOf,
	orderWordsOf,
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

test("each order's pick named: the second version shown first, then shown second", () => {
	expect(orderPicksOf(pick(1, 0.5), "original", "v2")).toEqual({
		bFirst: "v2",
		bSecond: "tie",
	});
	expect(orderWordsOf(pick(1, 0.5), "original", "v2")).toBe(
		"v2 first → v2 · v2 second → tie",
	);
	expect(orderWordsOf(pick(1, 0), "original", "v2")).toBe(
		"v2 first → v2 · v2 second → original",
	);
	// one order alone, or no picks: nothing to say
	const oneOrder: PairRow["readings"][number] = {
		reading: "kind",
		grader: "pairwise",
		bShare: 1,
	};
	expect(orderWordsOf(oneOrder, "original", "v2")).toBeUndefined();
});

test("a question's count: the pairs whose answer the order changed, of those asked both ways round", () => {
	const rows = [
		rowOf("p1", pick(1, 0.5)),
		rowOf("p2", pick(1, 1)),
		rowOf("p3", pick(0, 1)),
		rowOf("p4", { reading: "kind", grader: "pairwise", pending: true }),
		rowOf("p5", { reading: "facts", grader: "single", a: 3, b: 4 }),
	];
	expect(orderChangedOf(rows, "kind")).toEqual({ changed: 2, of: 3 });
	expect(orderChangedWords(orderChangedOf(rows, "kind"))).toBe(
		"order changed the answer on 2 of 3 pairs (the judge picked a side)",
	);
	// none changed: the line stays as it was
	expect(orderChangedWords({ changed: 0, of: 3 })).toBeUndefined();
	// a question not asked both ways round has none
	expect(orderChangedWords(orderChangedOf(rows, "facts"))).toBeUndefined();
});
