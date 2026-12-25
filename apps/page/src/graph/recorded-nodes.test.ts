import { expect, test } from "bun:test";
import type { RangeGraphSum, RunDetail } from "@graph-bench/contracts";
import {
	drawnNamesOf,
	insideUnseenOf,
	isRecorded,
	stepsInOrder,
	sumOfNode,
} from "./recorded-nodes";
import { togetherWordsOf } from "./sum-pane";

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
	untimed: ms === null ? runs : 0,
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
	// timed by what is inside: none of its runs is without a time
	expect(sumOfNode(sum, "research", true)?.untimed).toBe(0);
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

test("inside a subgraph that ran, a step no task was recorded of may have run; where some were, or the subgraph did not run, it did not", () => {
	const isUnseen = insideUnseenOf({
		tasks: [
			{ node: "research", namespace: "" },
			{ node: "offer", namespace: "" },
			{ node: "draft", namespace: "offer:1f" },
		],
	} as unknown as RunDetail);
	expect(isUnseen("research:think")).toBe(true);
	expect(isUnseen("offer:screen")).toBe(false);
	expect(isUnseen("publish:send")).toBe(false);
	expect(isUnseen("research")).toBe(false);
});

test("a step's time together says how many runs it is short of, and with none known is no 0", () => {
	expect(togetherWordsOf({ ms: 2000, untimed: 0 })).not.toContain("without");
	expect(togetherWordsOf({ ms: 2000, untimed: 3 })).toContain("3 runs without");
	expect(togetherWordsOf({ ms: null, untimed: 3 })).not.toMatch(/\d/);
});

test("steps no task was recorded of stand in the order they began, each above those inside it", () => {
	expect(
		stepsInOrder(
			["gatherer:placed", "gatherer:moved", "offer"],
			["inbox", "gatherer", "gatherer", "publish"],
		),
	).toEqual([
		"inbox",
		"gatherer",
		"gatherer:placed",
		"gatherer:moved",
		"offer",
		"publish",
	]);
});

test("a start that is known places a step, a parent has a line above its inner steps, and a step is there once", () => {
	const starts: Record<string, number> = {
		warmed: 100,
		"phase:judge": 200,
		read: 39,
		written: 900,
	};
	const called = ["warmed", "phase:judge"];
	const stored = drawnNamesOf(["read", "judge", "written"], called);
	expect(stepsInOrder(called, stored, (step) => starts[step])).toEqual([
		"read",
		"warmed",
		"phase",
		"phase:judge",
		"written",
	]);
});
