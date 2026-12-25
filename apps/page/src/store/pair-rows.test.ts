// A pair's store, aligned by item across the seed, the original and the version: where the two differ first, what both
// left alike and what neither changed apart; while the version is not replayed, only what the original changed.
import { expect, test } from "bun:test";
import type { StoreRead, StoreView } from "@graph-bench/contracts";
import { outsideReadsOf, pairRowsOf } from "./pair-rows";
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

test("T128 (V2-9): each side's reads outside the seed, the searches apart from the misses, as the CLI lists them", () => {
	const search = {
		step: 2,
		node: "read_notes",
		seq: 4,
		op: "search",
		namespace: ["notes"],
		result: [],
		miss: true,
	} as unknown as StoreRead;
	const get = {
		...search,
		seq: 5,
		op: "get",
		key: "n1",
		result: null,
	} as unknown as StoreRead;
	const reads = outsideReadsOf(PAIR_ORIGINAL, {
		...PAIR_VERSION,
		searchedOutside: [search],
		misses: [get],
	});
	expect(reads).toEqual([
		{ side: "b", kind: "searched outside the seed", read: search },
		{ side: "b", kind: "miss", read: get },
	]);
});

test("an item under an id of its own on each side is one row; two of a name on one side stay apart, never guessed", () => {
	const ids = [1, 2, 3].map((n) => `${n}c305f73-a24b-52bd-bde4-962703084a08`);
	const wrote = (...keys: string[]): StoreView => ({
		...PAIR_ORIGINAL,
		seed: [],
		changes: keys.map((key) => ({
			namespace: ["drafts"],
			key,
			change: "add",
			after: { pages: 2 },
		})),
	});
	const [one, other, third] = ids.map((id) => `write:${id}`) as [
		string,
		string,
		string,
	];
	expect(
		pairRowsOf(wrote(one), wrote(other)).map((row) => [
			row.key,
			row.keyOfB,
			row.group,
		]),
	).toEqual([[one, other, "same"]]);
	expect(pairRowsOf(wrote(one, third), wrote(other))).toHaveLength(3);
	expect(pairRowsOf(wrote("one"), wrote("other"))).toHaveLength(2);
});
