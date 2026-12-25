import { expect, test } from "bun:test";
import type { RunDetail } from "@graph-bench/contracts";
import { busyOfNodes } from "./node-busy";

const at = (second: number) => new Date(second * 1000).toISOString();
const task = (node: string, from: number, to?: number) => ({
	taskId: `${node}${from}`,
	node,
	namespace: "",
	step: 1,
	startedAt: at(from),
	...(to !== undefined && { endedAt: at(to) }),
});
const run = (tasks: unknown[], endedAt?: string) =>
	({ startedAt: at(0), endedAt, tasks }) as unknown as RunDetail;

test("a node's time is of its tasks with an end; with none recorded it has no time, and no 0", () => {
	const busy = busyOfNodes(
		run([task("a", 0, 2), task("a", 3), task("b", 4)], at(10)),
	);
	expect(busy.get("a")?.busyMs).toBe(2000);
	expect(busy.get("b")).toMatchObject({ tasks: 1, busyMs: null });
	// timed as its step, with others beside it: not its own time
	const beside = { ...task("c", 1, 9), isStepTime: true };
	expect(busyOfNodes(run([beside], at(10))).get("c")?.busyMs).toBeNull();
	// while the run goes, a task with no end is at work
	expect(busyOfNodes(run([task("b", 4)]), 6000).get("b")?.busyMs).toBe(2000);
});
