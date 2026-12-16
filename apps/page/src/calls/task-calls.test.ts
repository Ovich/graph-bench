// A call's task: the one its record names when that task is recorded; else the tasks of its node, at its step, at work
// when it was sent, each of them `maybe` when several ran side by side (redesign#D7, D20).
import { expect, test } from "bun:test";
import type { CallRow, RunDetail, RunTask } from "@graph-bench/contracts";
import { linkCalls, taskNodeOf } from "./task-calls";

const taskOf = (taskId: string, extra: Partial<RunTask> = {}): RunTask =>
	({
		taskId,
		node: "think",
		namespace: "",
		step: 2,
		startedAt: "2026-12-10T10:00:00.000Z",
		endedAt: "2026-12-10T10:00:10.000Z",
		...extra,
	}) as RunTask;

const callOf = (number: string, extra: Partial<CallRow> = {}): CallRow =>
	({
		seq: Number(number),
		kind: "model",
		number,
		node: "think",
		path: ["think"],
		step: 2,
		sentAt: "2026-12-10T10:00:05.000Z",
		...extra,
	}) as CallRow;

const runOf = (tasks: RunTask[]) => ({ tasks }) as RunDetail;

test("a call whose task id names a recorded task is that task's, whatever else ran beside it", () => {
	const links = linkCalls(runOf([taskOf("a"), taskOf("b")]), [
		callOf("0001", { taskId: "b" }),
	]);
	expect(links.tasksOf.get("0001")?.map((task) => task.taskId)).toEqual(["b"]);
	expect(links.ofTask.get("b")?.own.map((row) => row.number)).toEqual(["0001"]);
	expect(links.ofTask.get("a")?.shared).toEqual([]);
});

test("an id that names no recorded task falls back to the tasks of its node and step", () => {
	const links = linkCalls(runOf([taskOf("a")]), [
		callOf("0001", { taskId: "gone" }),
	]);
	expect(links.tasksOf.get("0001")?.map((task) => task.taskId)).toEqual(["a"]);
	expect(links.ofTask.get("a")?.own.map((row) => row.number)).toEqual(["0001"]);
});

test("parallel tasks and a call with no id: each task has it as one of several", () => {
	const links = linkCalls(runOf([taskOf("a"), taskOf("b")]), [callOf("0001")]);
	expect(links.ofTask.get("a")?.shared.map((row) => row.number)).toEqual([
		"0001",
	]);
	expect(links.ofTask.get("b")?.shared.map((row) => row.number)).toEqual([
		"0001",
	]);
	expect(links.ofTask.get("a")?.own).toEqual([]);
});

test("a task's node is named by its subgraphs' nodes first", () => {
	expect(taskNodeOf({ namespace: "research:7|deep:9", node: "think" })).toBe(
		"research:deep:think",
	);
	expect(taskNodeOf({ namespace: "", node: "think" })).toBe("think");
});
