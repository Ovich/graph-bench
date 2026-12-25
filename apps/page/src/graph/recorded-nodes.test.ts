import { expect, test } from "bun:test";
import type { RangeGraphSum } from "@graph-bench/contracts";
import { drawnNamesOf, isRecorded, sumOfNode } from "./recorded-nodes";

const node = (
	name: string,
	runs: number,
	calls: number,
	ms: number | null,
) => ({
	node: name,
	runs,
	calls,
	ms,
	failed: 0,
	cost: calls ? calls / 100 : null,
	storeOps: 0,
	writes: 0,
});
const sum = {
	graphId: "offer",
	runs: 9,
	nodes: [
		node("research", 7, 0, null),
		node("research:think", 7, 3, 300),
		node("research:read", 2, 1, 100),
		node("answer", 9, 9, 900),
	],
} as unknown as RangeGraphSum;

test("a closed subgraph has the runs of its own and the figures of what is inside; open, its own alone", () => {
	expect(sumOfNode(sum, "research", true)).toMatchObject({
		runs: 7,
		calls: 4,
		ms: 400,
		cost: 0.04,
	});
	expect(sumOfNode(sum, "research", false)?.calls).toBe(0);
	expect(sumOfNode(sum, "publish", true)).toBeUndefined();
});

test("a box is recorded by what is inside it; a name without its subgraph is the one step of that name", () => {
	expect(isRecorded("research", ["research:think"])).toBe(true);
	expect(isRecorded("re", ["research:think"])).toBe(false);
	const drawn = ["research:think", "a:save", "b:save"];
	expect(drawnNamesOf(["think", "save"], drawn)).toEqual([
		"research:think",
		"save",
	]);
});
