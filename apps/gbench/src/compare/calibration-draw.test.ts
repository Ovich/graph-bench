// Which pairs the human corrects the judges on: 18 a rubric, mostly close calls, 4 clear ones; all of them when fewer.
import { expect, test } from "bun:test";
import type { PairRecord } from "../records";
import { drawn } from "./calibration";

const side = { variant: "v", n: 1, text: "a reply" } as PairRecord["a"];
const grades = (a: number, b: number) => ({ a: { clear: a }, b: { clear: b } });

/** A pair a judge read: `better` with its grades, alone on its case unless `case` says otherwise. */
const pair = (
	n: number,
	better: PairRecord["better"],
	graded: [number, number],
	more: Partial<PairRecord> = {},
): PairRecord => ({
	n,
	blindId: `p-${n}`,
	case: `c${n}`,
	a: side,
	b: side,
	first: "a",
	file: 1,
	better,
	grades: grades(...graded),
	...more,
});

const KINDS = {
	within1: (n: number) => pair(n, "a", [7, 6]),
	againstGrades: (n: number) => pair(n, "a", [5, 8]),
	twice: (n: number) => pair(n, "a", [9, 4], { twice: true }),
	clear: (n: number) => pair(n, "a", [9, 4]),
};

test("mostly close calls: graded within 1, against the judge's own grades, picked twice, split on their case; then 4 clear", () => {
	const pairs = [
		...Array.from({ length: 6 }, (_, at) => KINDS.within1(at + 1)),
		...Array.from({ length: 6 }, (_, at) => KINDS.againstGrades(at + 7)),
		...Array.from({ length: 6 }, (_, at) => KINDS.twice(at + 13)),
		// split among the judges on one case
		pair(19, "a", [9, 4], { case: "split" }),
		pair(20, "b", [4, 9], { case: "split" }),
		...Array.from({ length: 20 }, (_, at) => KINDS.clear(at + 21)),
		// no judge read it: never asked
		pair(41, "tie", [5, 5], { file: undefined }),
	];
	const { pairs: asked, unseen } = drawn(pairs, []);
	const ns = asked.map(({ n }) => n);
	expect(ns).toHaveLength(18);
	expect(new Set(ns).size).toBe(18);
	expect(ns).not.toContain(41);
	expect(unseen).toBeUndefined();
	const isClear = (n: number) => n > 20 && n < 41;
	expect(ns.filter(isClear)).toHaveLength(4);
	expect(ns.filter((n) => n <= 20)).toHaveLength(14);
});

test("few close calls: the rest clear; fewer pairs than 18, all of them; those opened never", () => {
	const some = [
		...Array.from({ length: 3 }, (_, at) => KINDS.within1(at + 1)),
		...Array.from({ length: 30 }, (_, at) => KINDS.clear(at + 4)),
	];
	const ns = drawn(some, []).pairs.map(({ n }) => n);
	expect(ns).toHaveLength(18);
	expect(ns.filter((n) => n <= 3)).toHaveLength(3);
	const few = Array.from({ length: 10 }, (_, at) => KINDS.clear(at + 1));
	expect(drawn(few, []).pairs).toHaveLength(10);
	const opened = drawn(few, [1, 2]);
	expect(opened.pairs.map(({ n }) => n)).not.toContain(1);
	expect(opened).toMatchObject({ unseen: 8 });
});
