// The ids a call keeps from its stream namespace (findings#2.4): its task, and inside a subgraph the parallel copy it ran in.
import { expect, test } from "bun:test";
import { taskFieldOf } from "./call-fold";

test("a root node names its task only", () => {
	expect(taskFieldOf("think:aaaa")).toEqual({ taskId: "aaaa" });
});

test("a node in a subgraph names its task and the outer copy", () => {
	expect(taskFieldOf("scout:cccc|search:dddd")).toEqual({
		taskId: "dddd",
		copyId: "cccc",
	});
});

test("a namespace with no id names nothing", () => {
	expect(taskFieldOf("")).toEqual({});
});
