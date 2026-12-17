// A pairwise judge's lines (criterion-verdicts#D2): a pick per criterion, reason first; a line of before reads only once rewritten (records/pairs-by-criterion.ts).
import { expect, test } from "bun:test";
import type { PairRecord } from "../records";
import { pairsPicked } from "./judge-files";

const held = {
	n: 1,
	blindId: "p-1",
	case: "c",
	a: { variant: "A", n: 1, text: "x" },
	b: { variant: "B", n: 1, text: "y" },
	first: "b",
	file: 1,
} as PairRecord;
const criteria = [
	{ name: "clear", asks: "", grader: "pairwise" as const },
	{ name: "fits", asks: "", grader: "pairwise" as const },
	{ name: "tone", asks: "", grader: "single" as const },
];

test("a pick per criterion, as shown: A is the reply shown first; every criterion of the judge's or none", () => {
	const line = JSON.stringify({
		pair: "p-1",
		criteria: {
			clear: { why: "A names the date", pick: "A" },
			fits: { why: "same", pick: "tie" },
		},
	});
	const [picked] = pairsPicked(line, [held], criteria);
	// shown first is b
	expect(picked?.criteria).toEqual({
		clear: { pick: "b", why: "A names the date" },
		fits: { pick: "tie", why: "same" },
	});
	expect(picked).not.toHaveProperty("better");
	const lacking = JSON.stringify({
		pair: "p-1",
		criteria: { clear: { why: "", pick: "A" } },
	});
	expect(pairsPicked(lacking, [held], criteria)).toEqual([]);
	const wrong = JSON.stringify({
		pair: "p-1",
		criteria: { clear: { pick: "1" }, fits: { pick: "B" } },
	});
	expect(pairsPicked(wrong, [held], criteria)).toEqual([]);
});

test("a line of before is no pick: the records' open rewrote such files, a late one fails its judge", () => {
	const line = JSON.stringify({
		pair: "p-1",
		why: "1: dates",
		grades_1: { clear: 8, fits: 5 },
		grades_2: { clear: 6, fits: 5 },
	});
	expect(pairsPicked(line, [held], criteria)).toEqual([]);
});
