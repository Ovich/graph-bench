// A task the thread's history alone told of: timed by the checkpoints of its step, never one moment twice.
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from ".";

const folder = mkdtempSync(join(tmpdir(), "gbench-task-times-"));
const records = Records.open(folder, { home: folder, clock: () => new Date() });
afterAll(() => records.close());

const at = (seconds: number) =>
	new Date(Date.parse("2026-12-24T10:00:00Z") + seconds * 1_000).toISOString();

/** A run whose tasks started with their step, as an earlier bench wrote them: their end the same moment. */
function runWith(
	name: string,
	tasks: { node: string; step: number }[],
	checkpoints: number[],
	end: "same moment" | "none",
) {
	const run = { graphId: "agent_js", name };
	for (const { node, step } of tasks) {
		const startedAt = at((step - 1) * 4);
		const taskId = `${name}-${node}`;
		records.tasks.add(run, { namespace: "", node, taskId, step, startedAt });
		if (end === "same moment")
			records.tasks.end(run, taskId, { endedAt: startedAt });
	}
	for (const step of checkpoints)
		records.state.addCheckpoint(run, {
			namespace: "",
			checkpointId: `c${step}`,
			step,
			next: [],
			values: {},
			createdAt: at(step * 4),
		});
	return records.tasks
		.list(run)
		.map(({ node, startedAt, endedAt, isStepTime }) => [
			node,
			endedAt && (Date.parse(endedAt) - Date.parse(startedAt)) / 1_000,
			...(isStepTime ? ["the step's"] : []),
		]);
}

for (const end of ["same moment", "none"] as const)
	test(`a task whose end was recorded as ${end} ended with its step's checkpoint, its own time only where it ran alone`, () => {
		expect(
			runWith(
				`r-${end}`,
				[
					{ node: "callModel", step: 1 },
					{ node: "left", step: 2 },
					{ node: "right", step: 2 },
					{ node: "failed", step: 3 },
				],
				[0, 1, 2],
				end,
			),
		).toEqual([
			["callModel", 4],
			["left", 4, "the step's"],
			["right", 4, "the step's"],
			// its step left no checkpoint: nothing tells
			["failed", undefined],
		]);
	});

test("a time the stream gave stays", () => {
	const run = { graphId: "agent_js", name: "streamed" };
	const task = { namespace: "", node: "fast", taskId: "t", step: 1 };
	records.tasks.add(run, { ...task, startedAt: at(0) });
	records.tasks.end(run, "t", { endedAt: at(1) });
	records.state.addCheckpoint(run, {
		...{ namespace: "", checkpointId: "c1", step: 1, next: [], values: {} },
		createdAt: at(9),
	});
	expect(records.tasks.list(run)[0]?.endedAt).toBe(at(1));
});
