// What a narrow Cache row keeps (findings#B-c): a double write's reason stays with the figures of a partial read; a first write's goes first.
import { expect, test } from "bun:test";
import type { CacheCall, CacheRun } from "@graph-bench/contracts";
import { keptWordsOf } from "./cache-tool";

const callOf = (over: Partial<CacheCall>) =>
	({
		call: "0002",
		outcome: "written",
		read: 0,
		written: 900,
		plain: 0,
		...over,
	}) as CacheCall;
const cache = {
	doubleWrites: [{ calls: ["0001", "0003"] }],
} as unknown as CacheRun;

test("a double write keeps its reason", () => {
	expect(
		keptWordsOf(cache, callOf({ call: "0003", outcome: "double write" })),
	).toEqual(["double write with 0001"]);
});

test("a partial read keeps its figures, then a double write its reason", () => {
	expect(
		keptWordsOf(
			cache,
			callOf({ call: "0003", outcome: "double write", read: 400 }),
		),
	).toEqual(["read 400, wrote 900", "double write with 0001"]);
});

test("a first write keeps nothing: its reason is the first to go", () => {
	expect(
		keptWordsOf(cache, callOf({ cause: "first write of this prefix" })),
	).toEqual([]);
});
