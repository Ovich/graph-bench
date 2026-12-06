// What the Graph calls stale (see-graph PD75): a run node today's structure lacks, never one that ran inside a subgraph's node.
import { expect, test } from "bun:test";
import type { RunDetail } from "@graph-bench/contracts";
import { pictureOf, type ServedGraph } from "./graph-drawing";

const served: ServedGraph = {
	nodes: [{ id: "__start__" }, { id: "review" }, { id: "__end__" }],
	edges: [
		{ source: "__start__", target: "review" },
		{ source: "review", target: "__end__" },
	],
};

const runOf = (...tasks: { namespace: string; node: string }[]) =>
	({
		status: "success",
		tasks: tasks.map((task, at) => ({
			...task,
			taskId: `t${at}`,
			step: at,
			startedAt: "2026-12-06T10:00:00Z",
			endedAt: "2026-12-06T10:00:01Z",
		})),
	}) as unknown as RunDetail;

test("a node that ran inside a subgraph the structure keeps whole is not stale, at either xray", () => {
	const run = runOf(
		{ namespace: "", node: "review" },
		{ namespace: "review:abc", node: "inner" },
	);
	expect(pictureOf(served, run, 1).stale).toEqual([]);
	expect(pictureOf(served, run, 0).stale).toEqual([]);
});

test("a node the structure lacks outside any subgraph is stale", () => {
	const run = runOf({ namespace: "", node: "ghost" });
	expect(pictureOf(served, run, 1).stale).toEqual(["ghost"]);
});
