// V3-16: a run with no model call whose state was recorded (dev_state_py) offers its state, never only its graph.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { showVerb } from "./index";

function runWithCheckpoints(checkpointSteps: number[]) {
	const home = mkdtempSync(join(tmpdir(), "gbench-state-run-next-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, {
		home,
		clock: () => new Date("2026-12-22T10:00:00Z"),
	});
	const run = { graphId: "state_py", name: "r1" };
	records.runs.create({
		...run,
		threadId: "t",
		runId: "run-1",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
	});
	records.runs.update(run, { values: {}, status: "success" } as never);
	for (const step of checkpointSteps)
		records.checkpoints.add(run, {
			namespace: "",
			step,
			checkpointId: `c${step}`,
			createdAt: "2026-12-22T10:00:00Z",
		});
	const context = {
		folder,
		clock: () => new Date(),
		authHeader: undefined,
		records,
	};
	return showVerb(context, {
		verb: "show",
		args: ["state_py/r1"],
		flags: {},
		folder,
	});
}

test("V3-16: a run with state and no model call: next is its state read", async () => {
	const answer = await runWithCheckpoints([0, 1, 2]);
	expect(answer.next[0]).toBe("gbench show state_py/r1 --state");
});

test("V3-16: a run with neither: next is its graph, as before", async () => {
	const answer = await runWithCheckpoints([]);
	expect(answer.next).toEqual(["gbench show state_py"]);
});
