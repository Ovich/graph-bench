// The overview marks a comparison replaced by a newer one of the same versions, cases and kind (GP1 GUI-15).
import { expect, test } from "bun:test";
import type { ComparisonRecord } from "../records";
import { newerOfSameKind } from "./experiments-route";

const comparison = (
	n: number,
	setup: Partial<ComparisonRecord["setup"]> = {},
): ComparisonRecord =>
	({
		n,
		at: "2026-12-18T10:00:00.000Z",
		setup: { a: "original", b: "v2", ...setup },
	}) as ComparisonRecord;

test("a comparison is replaced by the newest later one of the same versions, cases and kind, and by no other", () => {
	const one = comparison(1);
	const all = [
		one,
		comparison(2),
		comparison(3, { b: "v3" }),
		comparison(4, { set: "test" }),
		comparison(5, { checksOnly: true }),
		comparison(6),
	];
	expect(newerOfSameKind(all, one)?.n).toBe(6);
	expect(newerOfSameKind(all, comparison(6))).toBeUndefined();
	expect(newerOfSameKind(all, comparison(3, { b: "v3" }))).toBeUndefined();
	expect(newerOfSameKind(all, comparison(4, { set: "test" }))).toBeUndefined();
});
