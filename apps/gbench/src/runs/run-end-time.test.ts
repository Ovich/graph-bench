// T20 (V4-18): a run closed from its thread takes its end from the server, never the bench's (re)start time.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ServerConnection } from "@graph-bench/langgraph";
import { Records } from "../records";
import { FollowedRuns } from "./followed-runs";

test("a run closed from its thread after a restart keeps the server's end", async () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-end-time-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const restartedAt = new Date("2026-12-04T16:31:05Z");
	const records = Records.open(folder, { home, clock: () => restartedAt });
	const run = {
		graphId: "agent_js",
		name: "r4",
		threadId: "t4",
		runId: "run-4",
		byBench: true,
	};
	records.runs.create({
		...run,
		startedBy: "graph-bench",
		worktree: "",
		commit: "",
		startedAt: "2026-12-04T16:30:39.000Z",
	});
	const thread = {
		thread_id: "t4",
		status: "idle",
		created_at: "2026-12-04T16:30:39.000Z",
		updated_at: "2026-12-04T16:30:47.100Z",
		metadata: {},
	};
	const realFetch = globalThis.fetch;
	globalThis.fetch = (async (input: string | URL | Request) => {
		const path = new URL(String(input)).pathname;
		if (path.endsWith("/state"))
			return Response.json({ values: {}, next: [], tasks: [], metadata: {} });
		if (path.endsWith("/runs/run-4"))
			return Response.json({
				run_id: "run-4",
				thread_id: "t4",
				status: "success",
				created_at: "2026-12-04T16:30:39.000Z",
				updated_at: "2026-12-04T16:30:47.100Z",
			});
		return Response.json(thread);
	}) as unknown as typeof fetch;
	try {
		const followed = new FollowedRuns(records, () => restartedAt);
		const server = {
			url: "http://agent-server.invalid",
			headers: {},
		} as unknown as ServerConnection;
		expect(await followed.end(server, run)).toBe(true);
	} finally {
		globalThis.fetch = realFetch;
	}
	// the bench's start (16:30:39.000) plus the server's 8.1 s
	expect(records.runs.get(run)?.endedAt).toBe("2026-12-04T16:30:47.100Z");
	records.close();
});

test("a refused run whose server ends it in the same instant reads 0 s, never negative (V3-15)", async () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-end-time-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const now = new Date("2026-12-04T16:40:00.500Z");
	const records = Records.open(folder, { home, clock: () => now });
	const run = {
		graphId: "agent_py",
		name: "r6",
		threadId: "t6",
		runId: "run-6",
		byBench: true,
	};
	// the bench records its start 0.1 s after the server created the run, which ended at once
	records.runs.create({
		...run,
		startedBy: "graph-bench",
		worktree: "",
		commit: "",
		startedAt: "2026-12-04T16:40:00.100Z",
	});
	const realFetch = globalThis.fetch;
	globalThis.fetch = (async (input: string | URL | Request) => {
		const path = new URL(String(input)).pathname;
		if (path.endsWith("/state"))
			return Response.json({ values: {}, next: [], tasks: [], metadata: {} });
		if (path.endsWith("/runs/run-6"))
			return Response.json({
				run_id: "run-6",
				thread_id: "t6",
				status: "error",
				created_at: "2026-12-04T16:40:00.000Z",
				updated_at: "2026-12-04T16:40:00.000Z",
			});
		return Response.json({
			thread_id: "t6",
			status: "error",
			created_at: "2026-12-04T16:40:00.000Z",
			updated_at: "2026-12-04T16:40:00.000Z",
			metadata: {},
		});
	}) as unknown as typeof fetch;
	try {
		const followed = new FollowedRuns(records, () => now);
		const server = {
			url: "http://agent-server.invalid",
			headers: {},
		} as unknown as ServerConnection;
		expect(
			await followed.end(server, run, "AnthropicInvalidRequestError"),
		).toBe(true);
	} finally {
		globalThis.fetch = realFetch;
	}
	const held = records.runs.get(run);
	expect(
		Date.parse(held?.endedAt ?? "") - Date.parse(held?.startedAt ?? ""),
	).toBe(0);
	records.close();
});
