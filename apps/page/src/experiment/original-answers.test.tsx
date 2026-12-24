// Which row of the original an address opens: a replay's own, or the pair it has since been judged in.
import { expect, test } from "bun:test";
import type { PairRow } from "@graph-bench/contracts";
import { originalRowOf } from "./original-answers";

const rows: PairRow[] = [
	{ id: "p1", case: "c1", replays: [1, 2], readings: [] },
	{ id: "p3", case: "c1", replays: [3], readings: [] },
	{ id: "p4", case: "c2", replays: [1], readings: [] },
];

test("a replay open stays open once it is judged with the one before it; one that is not there is not", () => {
	expect(originalRowOf(rows, "p1")?.id).toBe("p1");
	expect(originalRowOf(rows, "p2")?.id).toBe("p1");
	expect(originalRowOf(rows, "p3")?.id).toBe("p3");
	expect(originalRowOf(rows, "p5")).toBeUndefined();
	expect(originalRowOf(rows, undefined)).toBeUndefined();
});
