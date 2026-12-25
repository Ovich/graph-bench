// What a Cache row says, and what the double write it is in cost, in its own run or with another.
import { expect, test } from "bun:test";
import type { CacheCall, CacheRun } from "@graph-bench/contracts";
import {
	type CacheRow,
	doubleCostWordsOf,
	expiredWordsOf,
	remarksOf,
	shortReasonOf,
} from "./cache-tool";

/** A call of run `g/r2`, beside the double writes that run is in. */
const rowOf = (
	over: Partial<CacheCall>,
	group: Partial<CacheRun["doubleWrites"][number]> & { addresses: string[] },
) => {
	const call = {
		call: "0002",
		outcome: "written",
		read: 0,
		written: 900,
		plain: 0,
		...over,
	};
	return {
		key: `g/r2/${call.call}`,
		run: { address: "g/r2", graphId: "g" },
		cache: {
			doubleWrites: [
				{
					calls: group.addresses.map((address) => address.slice(-4)),
					prefixTokens: 3522,
					writtenTwice: 3522,
					cost: 0.00044,
					...group,
				},
			],
			rulesBroken: [],
		},
		call,
	} as unknown as CacheRow;
};
const pair = { addresses: ["g/r2/0002", "g/r2/0003"] };

test("a double write names the call that wrote first: by its number in the same run, by its address in another", () => {
	const second = { call: "0003", outcome: "double write" } as const;
	expect(remarksOf(rowOf(second, pair))).toEqual(["double write with 0002"]);
	expect(
		remarksOf(rowOf(second, { addresses: ["g/r1/0003", "g/r2/0003"] })),
	).toEqual(["double write with g/r1/0003"]);
});

test("a call that read most of its prompt says nothing in its row", () => {
	expect(remarksOf(rowOf({ read: 4000 }, pair))).toEqual([]);
	expect(remarksOf(rowOf({ read: 400 }, pair))).toContain(
		"read 400, wrote 900",
	);
});

test("a pair says its tokens written twice and what they cost, on either call", () => {
	for (const call of ["0002", "0003"])
		expect(doubleCostWordsOf(rowOf({ call }, pair))).toBe(
			"3,522 tokens written twice, $0.00044",
		);
});

test("a group of three says the group's total; an approximate one says so, and with no price gives tokens only", () => {
	expect(
		doubleCostWordsOf(
			rowOf(
				{},
				{ addresses: [...pair.addresses, "g/r2/0004"], writtenTwice: 7044 },
			),
		),
	).toBe("7,044 tokens written twice by the group of 3, $0.00044");
	expect(
		doubleCostWordsOf(rowOf({}, { ...pair, approximate: true, cost: null })),
	).toBe("≈ 3,522 tokens written twice");
});

test("a call in no double write says nothing", () => {
	expect(doubleCostWordsOf(rowOf({ call: "0001" }, pair))).toBeUndefined();
});

test("what a 1 h cache would have saved is said where it would have, marked where it is estimated", () => {
	expect(
		expiredWordsOf({ tokens: 2280, isEstimate: true, saved: 0.02 }),
	).toMatch(/^≈ 2,280 .*\$0\.02/);
	const dearer = expiredWordsOf({ tokens: 2280, saved: -0.02 });
	expect(dearer).toStartWith("2,280");
	expect(dearer).not.toContain("$");
	expect(expiredWordsOf({ tokens: 2280, saved: null })).toContain("no price");
});

test("a row with little room says what the reason comes to, for a setting changed too", () => {
	const short = (over: Partial<CacheCall>) => shortReasonOf(rowOf(over, pair));
	const cause = "an earlier block changed" as const;
	expect(short({ cause, changedBlock: "messages[0].content[0]" })).toBe(
		"block changed",
	);
	expect(short({ cause, changedBlock: "output_config.format" })).toBe(
		"other output format",
	);
});
