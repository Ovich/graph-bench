// A run recorded running when its instance stopped is settled once at the next start: the server's final answer, else
// unknown (instance stopped while running); never running and stopped by turns.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { FolderRuns } from "./folder-runs";

const now = new Date("2026-12-07T10:00:00Z");

function recordedRunning() {
	const home = mkdtempSync(join(tmpdir(), "gbench-left-running-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock: () => now });
	records.servers.upsert({
		url: "http://agent-server.invalid",
		language: "js",
		state: "up",
	});
	records.graphs.upsert({
		graphId: "application",
		url: "http://agent-server.invalid",
		language: "js",
		state: "up",
	});
	const run = {
		graphId: "application",
		name: "a6",
		threadId: "t6",
		runId: "run-6",
		byBench: true,
	};
	records.runs.create({
		...run,
		startedBy: "graph-bench",
		worktree: "",
		commit: "",
		startedAt: "2026-12-07T09:59:00.000Z",
	});
	// the second instance: a new FolderRuns on the same records
	const runs = new FolderRuns(records, {
		records,
		clock: () => now,
	} as never);
	return { records, runs, run };
}

test("a run left running, its server answering success, is settled success", async () => {
	const { records, runs, run } = recordedRunning();
	const realFetch = globalThis.fetch;
	globalThis.fetch = (async (input: string | URL | Request) => {
		const path = new URL(String(input)).pathname;
		if (path.endsWith("/history")) return Response.json([]);
		if (path.endsWith("/state"))
			return Response.json({ values: {}, next: [], tasks: [], metadata: {} });
		if (path.endsWith("/runs/run-6"))
			return Response.json({
				run_id: "run-6",
				thread_id: "t6",
				status: "success",
				created_at: "2026-12-07T09:59:00.000Z",
				updated_at: "2026-12-07T09:59:05.000Z",
			});
		return Response.json({
			thread_id: "t6",
			status: "idle",
			created_at: "2026-12-07T09:59:00.000Z",
			updated_at: "2026-12-07T09:59:05.000Z",
			metadata: {},
		});
	}) as unknown as typeof fetch;
	try {
		await runs.settleLeftRunning(run);
	} finally {
		globalThis.fetch = realFetch;
	}
	expect(records.runs.get(run)?.status).toBe("success");
	records.close();
});

test("a run left running, its server gone, is unknown once and stays so over repeated reads", async () => {
	const { records, runs, run } = recordedRunning();
	const realFetch = globalThis.fetch;
	globalThis.fetch = (async () => {
		throw new TypeError("connection refused");
	}) as unknown as typeof fetch;
	try {
		await runs.settleLeftRunning(run);
		const settled = records.runs.get(run);
		expect(settled?.status).toBe("unknown");
		const rowsAfterFirst = records.activity.tail(50).length;
		for (let read = 0; read < 5; read++) {
			expect(records.runs.get(run)?.status).toBe("unknown");
			expect(records.runs.get(run)?.endedAt).toBe(settled?.endedAt);
		}
		expect(records.activity.tail(50).length).toBe(rowsAfterFirst);
	} finally {
		globalThis.fetch = realFetch;
	}
	records.close();
});
