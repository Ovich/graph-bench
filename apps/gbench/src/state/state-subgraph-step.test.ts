// A subgraph's checkpoint is filed under the run's step its node ran in, once that step is recorded (findings#2.2, F6, FD4).
import { describe, expect, test } from "bun:test";
import { EXIT } from "@graph-bench/contracts";
import { StateAnswers } from "./state-answers";
import { StateReading } from "./state-reading";
import type { CheckpointState, StateSource, TaskState } from "./state-source";

const run = { graphId: "g", name: "r1" };
const context = { records: { project: { name: "demo" } } };

const checkpoint = (
	step: number,
	namespace = "",
	values: Record<string, unknown> = {},
): CheckpointState => ({
	checkpointId: `${namespace}@${step}`,
	parentId: null,
	namespace,
	step,
	source: "loop",
	next: [],
	values,
});
const task = (
	taskId: string,
	node: string,
	step: number,
	namespace = "",
): TaskState => ({
	taskId,
	namespace,
	node,
	step,
	input: null,
	result: null,
});

function sourceOf(
	checkpoints: CheckpointState[],
	tasks: TaskState[],
): StateSource {
	return {
		checkpoints: () => checkpoints,
		tasks: () => tasks,
		schemas: () => undefined,
		runsOfThread: () => [],
		threadOf: () => undefined,
		modelCallSteps: () => [],
	};
}

const rootStepsOf = (source: StateSource) =>
	StateReading.steps(source, run).map((step) => [step.stepRef, step.rootStep]);

describe("a subgraph's step is its node's root step", () => {
	// a subgraph's checkpoints arrive before the root step that holds them is written
	const twoInARow = sourceOf(
		[
			checkpoint(0, "refine:aaaaaaaa"),
			checkpoint(1),
			checkpoint(0, "refine:bbbbbbbb"),
			checkpoint(2),
		],
		[task("aaaaaaaa", "refine", 1), task("bbbbbbbb", "refine", 2)],
	);

	test("two passes of one node in a row: each its own task's step", () => {
		expect(rootStepsOf(twoInARow)).toEqual([
			["state@1/ns:refine@0#aaaaaaaa", 1],
			["state@1", 1],
			["state@2/ns:refine@0#bbbbbbbb", 2],
			["state@2", 2],
		]);
	});

	test("a run stopped inside the subgraph: its writes stay at the last step seen", () => {
		const stopped = sourceOf(
			[checkpoint(0), checkpoint(1, "refine:aaaaaaaa")],
			[task("aaaaaaaa", "refine", 1)],
		);
		expect(rootStepsOf(stopped)).toEqual([
			["state@0", 0],
			["state@0/ns:refine@1", 0],
		]);
	});

	test("a subgraph in a subgraph goes to the step of the outer node", () => {
		const nested = sourceOf(
			[
				checkpoint(0, "outer:oooooooo|inner:iiiiiiii"),
				checkpoint(0, "outer:oooooooo"),
				checkpoint(3),
			],
			[task("oooooooo", "outer", 3)],
		);
		expect(rootStepsOf(nested).map(([, step]) => step)).toEqual([3, 3, 3]);
	});

	test("a namespace with no task id: the next root step its node ran in", () => {
		const bare = sourceOf(
			[checkpoint(0, "refine"), checkpoint(4)],
			[task("t", "refine", 4)],
		);
		expect(rootStepsOf(bare)[0]?.[1]).toBe(4);
	});
});

describe("an address noted before the fix", () => {
	const source = sourceOf(
		[checkpoint(0, "refine:aaaaaaaa", { a: 1 }), checkpoint(1), checkpoint(2)],
		[task("aaaaaaaa", "refine", 2)],
	);

	test("opens the same write, one root step on, and says its new address", () => {
		const shown = StateAnswers.value(
			context,
			source,
			run,
			"state@1/ns:refine@0",
			"a",
			{},
		);
		expect(shown.exit).toBe(EXIT.done);
		expect(shown.text).toContain("g/r1/state@2/ns:refine@0");
	});
});
