// A home summed up read-only (index slice #1242): runs, the newest run across graphs, a running run; a newer schema
// is said, a home with no records is empty.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from ".";

function home() {
	const root = mkdtempSync(join(tmpdir(), "gbench-summary-"));
	const folder = join(root, "project");
	mkdirSync(folder);
	const records = Records.open(folder, {
		home: root,
		clock: () => new Date("2026-12-01T00:00:00Z"),
	});
	return { records, dir: records.project.recordsFolder };
}

const run = (graphId: string, name: string, startedAt: string) => ({
	graphId,
	name,
	threadId: `t-${name}`,
	runId: `lg-${name}`,
	startedBy: "graph-bench",
	byBench: true,
	worktree: "",
	commit: "",
	startedAt,
});

test("summaryAt: runs, the newest run across graphs, and whether one is running", () => {
	const { records, dir } = home();
	expect(Records.summaryAt(dir)).toEqual({
		runs: 0,
		served: false,
		graphRunning: false,
	});
	records.runs.create(run("agent", "r1", "2026-12-01T00:01:00.000Z"));
	records.runs.create(run("review", "r1", "2026-12-01T00:05:00.000Z"));
	records.runs.create(run("agent", "r2", "2026-12-01T00:03:00.000Z"));
	const raw = new Database(join(dir, "records.sqlite"));
	raw.run("UPDATE runs SET status = 'success'");
	expect(Records.summaryAt(dir)).toEqual({
		runs: 3,
		served: false,
		lastRun: {
			graph: "review",
			run: "r1",
			startedAt: "2026-12-01T00:05:00.000Z",
			status: "success",
		},
		graphRunning: false,
	});
	// a thread waiting on a later run's question leaves this run's own status
	raw.run(
		"UPDATE runs SET status = 'success', thread_status = 'interrupted' WHERE graph_id = 'review'",
	);
	expect(Records.summaryAt(dir)).toMatchObject({
		lastRun: { graph: "review", status: "success" },
	});
	// a thread waiting on this run's own question says `interrupted`
	raw.run(
		`UPDATE runs SET interrupt = '{"kind":"dynamic","node":"ask"}' WHERE graph_id = 'review'`,
	);
	expect(Records.summaryAt(dir)).toMatchObject({
		lastRun: { graph: "review", status: "interrupted" },
	});
	raw.run("UPDATE runs SET thread_status = NULL WHERE graph_id = 'review'");
	expect(Records.summaryAt(dir)).toMatchObject({
		lastRun: { graph: "review", status: "success" },
	});
	raw.run(
		"UPDATE runs SET status = 'running' WHERE graph_id = 'agent' AND name = 'r2'",
	);
	expect(Records.summaryAt(dir)).toMatchObject({ graphRunning: true });
	raw.close();
});

test("summaryAt: a newer schema is said, a home with no records is empty", () => {
	const { records, dir } = home();
	records.runs.create(run("agent", "r1", "2026-12-01T00:01:00.000Z"));
	const raw = new Database(join(dir, "records.sqlite"));
	raw.run("UPDATE schema_version SET version = 999");
	raw.close();
	expect(Records.summaryAt(dir)).toEqual({ newer: true });
	const empty = mkdtempSync(join(tmpdir(), "gbench-summary-empty-"));
	expect(Records.summaryAt(empty)).toEqual({ runs: 0, graphRunning: false });
});
