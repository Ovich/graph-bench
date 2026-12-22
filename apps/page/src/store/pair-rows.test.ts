// A pair's store, aligned by item across the seed, the original and the version: where the two differ first, what both
// left alike and what neither changed apart; while the version is not replayed, only what the original changed.
import { expect, test } from "bun:test";
import { pairRowsOf } from "./pair-rows";
import { PAIR_ORIGINAL, PAIR_VERSION } from "./store.fixture";

const both = pairRowsOf(PAIR_ORIGINAL, PAIR_VERSION);
test("every item of the seed and every one either side changed, each in its group", () => {
	expect(both.map((row) => [row.key, row.group])).toEqual([
		["bio", "same"],
		["tier", "differ"],
		["theme", "differ"],
		["digest", "same"],
		["locale", "unchanged"],
	]);
});

test("while the version is not replayed: only what the original changed, against the seed", () => {
	const alone = pairRowsOf(PAIR_ORIGINAL);
	expect(alone.map((row) => [row.key, row.group, row.b])).toEqual([
		["bio", "differ", undefined],
		["tier", "differ", undefined],
		["theme", "differ", undefined],
		["digest", "differ", undefined],
	]);
});
