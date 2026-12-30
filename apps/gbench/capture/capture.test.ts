// The hooks' capture tests (capture-hook#D1-D5, D13, D25), per language, against the examples' stand-in:
// a request and its response recorded exactly, the fake key in no byte written, the tags, CI off, fail-safe, bypass.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { git } from "../src/lib/git-fixture";
import {
	assembleCalls,
	capturedBytes,
	capturedLines,
	captureFiles,
	FAKE_KEY,
	type Hook,
	runClient,
	type StandIn,
	startStandIn,
} from "./capture-harness.ts";

const PER_RUN_TIMEOUT_MS = 120_000;
let standIn: StandIn;
beforeAll(async () => {
	standIn = await startStandIn();
});
afterAll(() => standIn.stop());

const hooks: Hook[] = ["node", "python"];

describe.each(hooks)("the %s hook", (hook) => {
	test(
		"records a streamed and an unstreamed call exactly, with the key redacted",
		async () => {
			const run = await runClient(hook, standIn.url, "sequential", 2);
			expect(run.exitCode).toBe(0);
			const calls = assembleCalls(capturedLines(run.captureDir));
			expect(calls).toHaveLength(2);
			const [streamed, unstreamed] = [calls[0], calls[1]];
			expect(
				JSON.parse(streamed?.requestBody.toString("utf8") ?? ""),
			).toMatchObject({ model: "claude-haiku-5-5", stream: true });
			expect(
				JSON.parse(unstreamed?.requestBody.toString("utf8") ?? ""),
			).toMatchObject({ stream: false });
			expect(streamed?.start).toMatchObject({
				method: "POST",
				path: "/v1/messages",
				retry: 0,
			});
			expect(streamed?.response?.status).toBe(200);
			expect(streamed?.done).toBeDefined();
			// the bytes the client received are the bytes recorded, for the first (streamed) call
			expect(streamed?.responseBody.toString("base64")).toBe(
				run.output.firstBody ?? "",
			);
			expect(streamed?.responseBody.toString("utf8")).toContain(
				"message_start",
			);
			expect(unstreamed?.responseBody.toString("utf8")).toContain(
				'"type":"message"',
			);
			const headers = streamed?.start.request_headers as Record<string, string>;
			expect(headers["x-api-key"]).toBe("[redacted]");
			expect(headers.authorization).toBe("[redacted]");
			expect(headers["content-type"]).toBe("application/json");
			// D13: the fake key is in no byte written, in a header, in the query string, or anywhere
			expect(capturedBytes(run.captureDir)).not.toContain(FAKE_KEY);
			expect(capturedBytes(run.captureDir)).not.toContain(
				FAKE_KEY.slice(0, 20),
			);
			const statuses = capturedLines(run.captureDir).filter(
				(line) => line.type === "status",
			);
			expect(statuses.map((line) => line.phase)).toEqual([
				"load",
				"first_call",
				"exit",
			]);
			expect(statuses.at(-1)?.calls).toBe(2);
			expect(statuses[0]?.cwd).toBeString();
			// T12: the Node hook names the bench version of its copy; run from the repository, `source`
			if (hook === "node") expect(statuses[0]?.hook).toBe("source");
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"FIX10 NEW-13: a class-named call is labelled by its metadata's label and its tags, seq:* left out",
		async () => {
			const run = await runClient(hook, standIn.url, "labelled", 1);
			expect(run.exitCode, JSON.stringify(run.output)).toBe(0);
			expect(
				assembleCalls(capturedLines(run.captureDir))[0]?.start.labels,
			).toEqual(["offer.settle"]);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"tags a call with LangGraph's run context",
		async () => {
			const run = await runClient(hook, standIn.url, "tagged", 1);
			expect(run.exitCode).toBe(0);
			expect(
				assembleCalls(capturedLines(run.captureDir))[0]?.start,
			).toMatchObject({
				thread_id: "thread-1",
				run_id: "run-1",
				assistant_id: "assistant-1",
				node: "agent",
				checkpoint_ns: "agent:task-1",
				task_id: "task-1",
				step: 3,
			});
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"keys an app's in-process invokes apart and passes graph_id (app-project#1261; the marker is a LangGraph internal: a failure after an upgrade means it moved)",
		async () => {
			const run = await runClient(hook, standIn.url, "invokes", 1);
			expect(run.exitCode).toBe(0);
			const starts = assembleCalls(capturedLines(run.captureDir)).map(
				(call) => call.start as Record<string, unknown>,
			);
			const keyOf = (graph: string | undefined) =>
				new Set(
					starts
						.filter((s) => (s.graph_id ?? undefined) === graph)
						.map((s) => s.root_run_id),
				);
			expect(starts).toHaveLength(4);
			expect(keyOf("g1").size).toBe(1);
			expect(keyOf(undefined).size).toBe(1);
			expect([...keyOf("g1")][0]).not.toEqual([...keyOf(undefined)][0]);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"does nothing under CI: no file is written",
		async () => {
			const run = await runClient(hook, standIn.url, "sequential", 1, {
				CI: "true",
			});
			expect(run.exitCode).toBe(0);
			expect(run.output.lengths?.[0]).toBeGreaterThan(0);
			expect(captureFiles(run.captureDir)).toEqual([]);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"keeps no call made outside a LangGraph run, and a process that makes none writes no file",
		async () => {
			const run = await runClient(hook, standIn.url, "no-graph", 2);
			expect(run.exitCode).toBe(0);
			expect(run.output.lengths).toHaveLength(2);
			expect(run.output.lengths?.[0]).toBeGreaterThan(0);
			expect(captureFiles(run.captureDir)).toEqual([]);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"lets the call through untouched when its own writing fails",
		async () => {
			const run = await runClient(hook, standIn.url, "dir-removed", 1);
			expect(run.exitCode).toBe(0);
			expect(run.output.lengths?.[0]).toBeGreaterThan(0);
			expect(captureFiles(run.captureDir)).toEqual([]);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"says bypass for a model call it cannot capture",
		async () => {
			const run = await runClient(
				hook,
				standIn.url,
				hook === "node" ? "node-http" : "urllib",
				1,
			);
			expect(run.exitCode).toBe(0);
			const lines = capturedLines(run.captureDir);
			expect(lines.find((line) => line.phase === "bypass")).toMatchObject({
				type: "status",
				phase: "bypass",
			});
			expect(lines.some((line) => line.type === "start")).toBe(false);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"T59b: writes one file per UTC day, each starting with the process's load line and holding its calls whole",
		async () => {
			const run = await runClient(hook, standIn.url, "next-day", 1);
			expect(run.exitCode).toBe(0);
			const days = captureFiles(run.captureDir).sort();
			expect(days).toHaveLength(2);
			const [first, second] = days.map((name) => name.split(".")[1] ?? "");
			expect(Date.parse(second ?? "") - Date.parse(first ?? "")).toBe(
				86_400_000,
			);
			for (const name of days) {
				const file = readFileSync(join(run.captureDir, name), "utf8")
					.split("\n")
					.filter(Boolean)
					.map((line) => JSON.parse(line));
				expect(file[0]).toMatchObject({ type: "status", phase: "load" });
				const calls = assembleCalls(file);
				expect(calls).toHaveLength(1);
				expect(calls[0]?.done).toBeDefined();
			}
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"deletes the hooks' files nobody read for 90 days as it opens a day's, never another file, never sooner than the folder's own retention",
		async () => {
			const folder = mkdtempSync(join(tmpdir(), "gbench-unread-"));
			const aged = (name: string, days: number, text = "") => {
				writeFileSync(join(folder, name), text);
				const at = new Date(Date.now() - days * 86_400_000);
				utimesSync(join(folder, name), at, at);
			};
			aged("1.2026-01-01.jsonl", 91);
			aged("2.jsonl", 91);
			aged("3.2026-01-03.jsonl", 89);
			aged("notes.jsonl", 400);
			const left = async () => {
				const run = await runClient(hook, standIn.url, "sequential", 1, {
					GBENCH_CAPTURE_DIR: folder,
				});
				expect(run.exitCode).toBe(0);
				return [
					"1.2026-01-01.jsonl",
					"2.jsonl",
					"3.2026-01-03.jsonl",
					"notes.jsonl",
				].filter((name) => existsSync(join(folder, name)));
			};
			expect(await left()).toEqual(["3.2026-01-03.jsonl", "notes.jsonl"]);
			aged("1.2026-01-01.jsonl", 200);
			aged("retention-days", 0, "365\n");
			expect(await left()).toEqual([
				"1.2026-01-01.jsonl",
				"3.2026-01-03.jsonl",
				"notes.jsonl",
			]);
			rmSync(join(folder, "retention-days"));
			aged("hook.json", 0, '{ "servedGraphs": [], "keepDays": 365 }');
			expect(await left()).toEqual([
				"1.2026-01-01.jsonl",
				"3.2026-01-03.jsonl",
				"notes.jsonl",
			]);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test.skipIf(process.platform !== "win32")(
		"creates its folder with the ACL it inherits, so the folder's own user can list and write it (capture-hook#D34c)",
		async () => {
			const run = await runClient(hook, standIn.url, "sequential", 1);
			expect(run.exitCode).toBe(0);
			const listed = spawnSync("icacls", [run.captureDir], {
				encoding: "utf8",
				windowsHide: true,
			}).stdout;
			expect(listed).toContain("(I)");
			expect(listed).toContain(userInfo().username);
		},
		PER_RUN_TIMEOUT_MS,
	);
});

test("T42: the hooks, loaded from the source tree above, leave it as it is: no load mark, nothing untracked", () => {
	expect(existsSync(join(import.meta.dir, "loaded"))).toBe(false);
	const untracked = git(
		import.meta.dir,
		"ls-files",
		"--others",
		"--exclude-standard",
		"--",
		".",
	);
	expect(untracked).toBe("");
});
