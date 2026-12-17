import { expect, test } from "bun:test";
import { changeRowsOf, rubricsOver } from "./rubric-line";

const asks = (name: string, words = `${name}?`) => ({
	name,
	asks: words,
	grader: "pairwise" as const,
});

test("a rubric beside the one before: what stays, what is asked otherwise, what came and what went, a script's check too", () => {
	const at = "2026-12-14T11:00:00.000Z";
	const before = {
		at,
		criteria: [asks("dates"), asks("followed"), asks("friend")],
	};
	const now = {
		at,
		criteria: [asks("dates"), asks("followed", "alone?"), asks("shut")],
		changes: {
			added: ["shut", "length"],
			dropped: ["friend"],
			reworded: ["followed"],
		},
	};
	expect(changeRowsOf(now, before)).toEqual([
		{ name: "dates", what: "the same", before: "dates?", now: "dates?" },
		{
			name: "followed",
			what: "reworded",
			before: "followed?",
			now: "alone?",
		},
		{ name: "shut", what: "added", now: "shut?" },
		{ name: "length", what: "added", now: "checked by a script" },
		{ name: "friend", what: "dropped", before: "friend?" },
	]);
});

test("a rubric stands under the comparisons it judged, the first at the end; one that judged none yet stands over all", () => {
	const rubrics = [1, 2, 3].map((n) => ({ n, criteria: [], at: "" }));
	const judged = (rubric: number) =>
		({ comparison: { rubric } }) as Parameters<typeof rubricsOver>[1][number];
	const over = (rows: Parameters<typeof rubricsOver>[1]) =>
		rubricsOver({ rubrics }, rows).map((each) => each.map(({ n }) => n));
	expect(over([judged(2), {}, judged(2), judged(1)])).toEqual([
		[3],
		[],
		[],
		[2],
		[1],
	]);
	expect(over([])).toEqual([[3, 2, 1]]);
});
