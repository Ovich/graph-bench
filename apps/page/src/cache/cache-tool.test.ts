// What a narrow Cache row keeps (findings#B-c): a double write's reason stays with the figures of a partial read; a first write's goes first.
import { expect, test } from "bun:test";
import type { CacheCall, CacheRun } from "@graph-bench/contracts";
import { doubleCostWordsOf, keptWordsOf } from "./cache-tool";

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

const groupOf = (
	calls: string[],
	over: Partial<CacheRun["doubleWrites"][number]> = {},
) =>
	({
		doubleWrites: [
			{ calls, prefixTokens: 3522, writtenTwice: 3522, cost: 0.00044, ...over },
		],
	}) as unknown as CacheRun;

test("a pair says its tokens written twice and what they cost, on either call", () => {
	const pair = groupOf(["0002", "0003"]);
	for (const call of ["0002", "0003"])
		expect(doubleCostWordsOf(pair, callOf({ call }))).toBe(
			"3,522 tokens written twice, $0.000440",
		);
});

test("a group of three says the group's total, not the call's", () => {
	expect(
		doubleCostWordsOf(
			groupOf(["0002", "0003", "0004"], { writtenTwice: 7044 }),
			callOf({ call: "0003" }),
		),
	).toBe("7,044 tokens written twice by the group of 3, $0.000440");
});

test("an approximate group says so, and one with no price gives tokens only", () => {
	expect(
		doubleCostWordsOf(
			groupOf(["0002", "0003"], { approximate: true, cost: null }),
			callOf({ call: "0002" }),
		),
	).toBe("≈ 3,522 tokens written twice");
});

test("a call in no double write says nothing", () => {
	expect(
		doubleCostWordsOf(groupOf(["0002", "0003"]), callOf({ call: "0001" })),
	).toBeUndefined();
});
