// A pair's store, aligned by item across the seed, the original and the version: where the two differ first, what both
// left alike and what neither changed apart; while the version is not replayed, only what the original changed.
import { expect, test } from "bun:test";
import {
	changeCountsOf,
	type PairRow,
	pairRowsOf,
	seedCellOf,
	sideCellOf,
} from "./pair-rows";
import { PAIR_ORIGINAL, PAIR_VERSION } from "./store.fixture";

const both = pairRowsOf(PAIR_ORIGINAL, PAIR_VERSION);
const rowOf = (rows: PairRow[], key: string) => {
	const row = rows.find((each) => each.key === key);
	if (!row) throw new Error(`no row ${key}`);
	return row;
};
const cells = (row: PairRow) =>
	[
		seedCellOf(row),
		sideCellOf(row, row.a, row.b),
		row.b ? sideCellOf(row, row.b, row.a) : undefined,
	].map((cell) =>
		cell ? [cell.mark, cell.text].filter(Boolean).join(" ") : "not replayed",
	);

test("every item of the seed and every one either side changed, each in its group", () => {
	expect(both.map((row) => [row.key, row.group])).toEqual([
		["bio", "same"],
		["tier", "differ"],
		["theme", "differ"],
		["digest", "same"],
		["locale", "unchanged"],
	]);
});

test("a cell says the path a side changed and its new value; an add its values, those that differ first", () => {
	expect(cells(rowOf(both, "tier"))).toEqual([
		"not in the seed",
		'+ tier "gold" · since "2026-12-01"',
		'+ tier "silver" · since "2026-12-01"',
	]);
	expect(cells(rowOf(both, "theme"))).toEqual([
		'"dark"',
		"− removed",
		"unchanged",
	]);
	expect(cells(rowOf(both, "digest"))).toEqual([
		'{every: "week", at: "08:00"}',
		'~ every "day"',
		'~ every "day"',
	]);
	expect(sideCellOf(rowOf(both, "locale"), rowOf(both, "locale").a)).toEqual({
		paths: [],
		text: "unchanged",
		quiet: true,
	});
});

test("while the version is not replayed: only what the original changed, against the seed", () => {
	const alone = pairRowsOf(PAIR_ORIGINAL);
	expect(alone.map((row) => [row.key, row.group, row.b])).toEqual([
		["bio", "differ", undefined],
		["tier", "differ", undefined],
		["theme", "differ", undefined],
		["digest", "differ", undefined],
	]);
	expect(cells(rowOf(alone, "bio"))).toEqual([
		'{text: "Ada works on the billing team. She…", lang: "en"}',
		'~ text "…sailing…"',
		"not replayed",
	]);
});

test("each side's changes counted for its head: +2 ~1 −1", () => {
	expect(changeCountsOf(PAIR_ORIGINAL)).toBe("+1 ~2 −1");
	expect(changeCountsOf(PAIR_VERSION)).toBe("+1 ~2");
	expect(changeCountsOf({ ...PAIR_VERSION, changes: [] })).toBe("");
});
