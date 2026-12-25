// A run the bench once recorded as begun when it first saw it: read as begun with its input, as long as it was.
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from ".";

const folder = mkdtempSync(join(tmpdir(), "gbench-run-times-"));
const records = Records.open(folder, { home: folder, clock: () => new Date() });
afterAll(() => records.close());

const NOON = Date.parse("2026-12-24T12:00:00Z");
const at = (seconds: number) => new Date(NOON + seconds * 1_000).toISOString();

/** A run recorded from 100 s to 103 s, its thread's checkpoints and one task from the history. */
function recorded(
	name: string,
	{ by = "the app", status = "success", source = "input", from = 0 } = {},
) {
	const run = { graphId: "research_js", name };
	records.runs.create({
		...run,
		threadId: "t",
		runId: `id-${name}`,
		startedBy: by,
		byBench: by === "graph-bench",
		worktree: "",
		commit: "",
		status: status as "success",
		startedAt: at(100),
		endedAt: at(103),
	});
	const checkpoint = { namespace: "", next: [], values: {} };
	records.state.addCheckpoint(run, {
		...{ ...checkpoint, checkpointId: `${name}-0`, step: -1, source },
		createdAt: at(from),
	});
	records.state.addCheckpoint(run, {
		...{ ...checkpoint, checkpointId: `${name}-1`, step: 1, source: "loop" },
		createdAt: at(source === "input" ? from + 2 : 102),
	});
	records.tasks.add(run, {
		...{ namespace: "", node: "think", taskId: name, step: 1 },
		startedAt: at(from),
	});
	return run;
}

test("a run seen late began with its input, its length kept, however it is read", () => {
	const run = recorded("late");
	const times = { startedAt: at(0), endedAt: at(3) };
	expect(records.runs.get(run)).toMatchObject(times);
	expect(records.runs.factsOf(run)).toMatchObject(times);
	expect(records.runs.listings({ limit: 9 })[0]).toMatchObject(times);
	expect(records.runs.heads({ limit: 9 })[0]).toMatchObject(times);
	expect(records.tasks.list(run)[0]).toMatchObject({
		startedAt: at(0),
		endedAt: at(2),
	});
	// the time it ran in finds it, though it was recorded after it
	const names = (from: number, to: number) =>
		records.runs.headsBetween(at(from), at(to)).map(({ name }) => name);
	expect(names(-10, 50)).toEqual(["late"]);
	expect(names(5, 50)).toEqual([]);
});

test("a cut run keeps its end, the bench's own run and the app's their start", () => {
	expect(records.runs.get(recorded("cut", { status: "cut" }))).toMatchObject({
		startedAt: at(0),
		endedAt: at(103),
	});
	for (const by of ["graph-bench", "app"])
		expect(records.runs.get(recorded(by, { by }))).toMatchObject({
			startedAt: at(100),
			endedAt: at(103),
		});
});

test("a run that went on with its thread has no step before its start", () => {
	const run = recorded("resumed", { source: "loop", from: -3_600 });
	expect(records.runs.get(run)?.startedAt).toBe(at(100));
	expect(records.tasks.list(run)[0]).toMatchObject({
		startedAt: at(100),
		endedAt: at(102),
	});
});
