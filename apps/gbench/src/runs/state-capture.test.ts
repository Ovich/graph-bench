// A run's state reaches the records from its stream and its thread's history (graph-bench-state#D1, #D2, #D3),
// on the parts a served nested_py run sent (state/reading/fixtures, D26).
import { Database } from "bun:sqlite";
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderHash } from "../lib/folder-hash";
import { Records } from "../records";
import nestedRun from "../state/reading/fixtures/nested_py.run.json";
import { captureThreadHistory, StreamedState } from "./state-capture";

type Part = { event: string; data: Record<string, unknown> };

const home = mkdtempSync(join(tmpdir(), "gbench-state-"));
const folder = join(home, "project");
mkdirSync(folder);
const records = Records.open(folder, { home, clock: () => new Date() });
afterAll(() => records.close());

const runOf = (name: string) => ({
	graphId: "nested_py",
	name,
	threadId: nestedRun.threadId,
	runId: String(nestedRun.history[0]?.metadata.run_id),
});

test("the stream's checkpoints keep their state per namespace, and each task its input and result", () => {
	const run = runOf("r1");
	const state = new StreamedState(records, run, () => "t");
	for (const part of nestedRun.stream as Part[]) {
		const [event, ...namespace] = part.event.split("|");
		const ns = namespace.join("|");
		if (event === "checkpoints") {
			const configurable = (
				part.data.config as { configurable: Record<string, string> }
			).configurable;
			state.checkpoint(ns, part.data, String(configurable.checkpoint_id));
		} else if (event === "tasks")
			if ("result" in part.data) state.taskEnded(ns, part.data, undefined);
			else state.taskStarted(ns, part.data);
	}
	const checkpoints = records.state.checkpointsOf(run);
	expect(
		checkpoints.filter((each) => each.namespace === "refine"),
	).toHaveLength(4);
	expect(checkpoints.at(-1)).toMatchObject({
		namespace: "",
		step: 3,
		source: "loop",
		next: [],
		values: { stage: "done", document: { version: 2 } },
	});
	const polish = records.state
		.tasksOf(run)
		.find((task) => task.node === "polish");
	expect(polish).toMatchObject({
		namespace: "refine",
		input: { document: { version: 1 } },
		result: { requirements: [{ id: "r3", text: "Cite the source" }] },
	});
});

test("identical channel values are stored once", () => {
	const run = runOf("r2");
	const values = {
		topic: "same once",
		requirements: [{ id: "r1", text: "only here" }],
	};
	const blobsHeld = () =>
		new Database(
			join(
				home,
				".graph-bench",
				"projects",
				folderHash(folder),
				"records.sqlite",
			),
			{ readonly: true },
		)
			.query<{ count: number }, []>("SELECT COUNT(*) AS count FROM state_blobs")
			.get()?.count;
	const before = blobsHeld() ?? 0;
	records.state.addCheckpoint(run, {
		namespace: "",
		checkpointId: "a",
		step: 0,
		next: [],
		values,
		createdAt: "t",
	});
	records.state.addCheckpoint(run, {
		namespace: "",
		checkpointId: "b",
		step: 1,
		next: [],
		values,
		createdAt: "t",
	});
	expect(blobsHeld()).toBe(before + 2);
	expect(records.state.checkpointsOf(run).map((each) => each.values)).toEqual([
		values,
		values,
	]);
});

test("the thread's history, read whole, gives the run's root checkpoints and task results", async () => {
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: () => Response.json(nestedRun.history),
	});
	const run = runOf("r3");
	await captureThreadHistory(
		records,
		{ url: `http://127.0.0.1:${server.port}`, headers: {} },
		run,
		() => "t",
	);
	server.stop(true);
	const checkpoints = records.state.checkpointsOf(run);
	expect(checkpoints.map((each) => each.step)).toEqual([-1, 0, 1, 2, 3]);
	expect(
		records.state.tasksOf(run).find((task) => task.node === "finish"),
	).toMatchObject({
		result: { stage: "done" },
		step: 3,
	});
});
