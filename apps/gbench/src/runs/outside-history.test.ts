// An outside run's root nodes, read once from its thread's history (findings#2.3): this run's states, plus the one an
// answered question went on from; a node already recorded at its step is not recorded again.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ThreadState } from "@graph-bench/langgraph";
import { Records } from "../records";
import { nodesRanInHistory } from "./state-capture";

const state = (
	id: string,
	parent: string | null,
	over: { run?: string; step: number; source?: string; next: string[] },
): ThreadState => ({
	values: {},
	next: over.next,
	tasks: [],
	checkpoint: { thread_id: "t", checkpoint_ns: "", checkpoint_id: id },
	parent_checkpoint: parent ? { checkpoint_id: parent } : null,
	metadata: {
		run_id: over.run ?? "run-1",
		step: over.step,
		source: over.source ?? "loop",
	},
	created_at: null,
});
const nodesOf = (found: ReturnType<typeof nodesRanInHistory>) =>
	found.map((each) => each.node).join(" -> ");

// newest first, as the server lists it
const FIRST = [
	state("c3", "c2", { step: 1, next: [] }),
	state("c2", "c1", { step: 0, next: ["approve"] }),
	state("c1", "c0", { step: -1, source: "input", next: ["draft"] }),
];

test("a run that asks and waits: its nodes once", () => {
	const asked = FIRST.filter((each) => each.checkpoint.checkpoint_id !== "c3");
	expect(nodesOf(nodesRanInHistory(asked, "run-1", []))).toBe(
		"draft -> approve",
	);
});

test("a run that answers the question starts from the state it went on from", () => {
	const history = [
		state("c6", "c5", { run: "run-2", step: 3, next: [] }),
		state("c5", "c4", { run: "run-2", step: 2, next: ["done"] }),
		state("c4", "c3", {
			run: "run-2",
			step: 1,
			source: "update",
			next: ["publish"],
		}),
		state("c3", "c2", { run: "run-1", step: 1, next: ["approve"] }),
		...FIRST.slice(1),
	];
	expect(nodesOf(nodesRanInHistory(history, "run-2", []))).toBe(
		"approve -> publish -> done",
	);
});

test("the second run on a thread has none of the first run's nodes", () => {
	const history = [
		state("d2", "d1", { run: "run-2", step: 0, next: ["plan"] }),
		state("d1", "c3", {
			run: "run-2",
			step: -1,
			source: "input",
			next: ["__start__"],
		}),
		...FIRST,
	];
	expect(nodesOf(nodesRanInHistory(history, "run-2", []))).toBe("plan");
});

test("a node the records hold at its step is not added; a history that lists no task adds none", () => {
	expect(nodesRanInHistory(FIRST, "run-1", ["0 draft", "1 approve"])).toEqual(
		[],
	);
	expect(
		nodesRanInHistory([state("x", null, { step: 0, next: [] })], "run-1", []),
	).toEqual([]);
});

test("records recorded twice before are read once: the checkpoint-id copies go where a real task has the node and step", () => {
	const root = mkdtempSync(join(tmpdir(), "gbench-doubled-"));
	const folder = join(root, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home: root, clock: () => new Date() });
	const run = { graphId: "g", name: "r1" };
	records.runs.create({
		...run,
		threadId: "t",
		runId: "run-1",
		startedBy: "app",
		byBench: false,
		worktree: "",
		commit: "",
		startedAt: "2026-12-01T00:00:00.000Z",
	});
	const add = (taskId: string, node: string, step: number) =>
		records.tasks.add(run, {
			namespace: "",
			node,
			taskId,
			step,
			startedAt: "2026-12-01T00:00:00.000Z",
		});
	add("uuid-1", "draft", 1);
	add("uuid-2", "approve", 2);
	add("c1:draft", "draft", 1);
	add("c2:approve", "approve", 2);
	// forked thread: two copies with no real task to tell them apart both stay
	add("c9:merge", "merge", 3);
	add("c8:merge", "merge", 3);
	expect(records.tasks.list(run).map((task) => task.taskId)).toEqual([
		"uuid-1",
		"uuid-2",
		"c9:merge",
		"c8:merge",
	]);
	// a node recorded last, as an outside run's history adds them, is read in its step
	add("late", "start", 0);
	expect(records.tasks.list(run).map((task) => task.node)[0]).toBe("start");
	records.close();
});
