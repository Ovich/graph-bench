// The run's calls in the records (calls#D10): written, read back, and a v1 database upgraded in place.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderHash } from "../lib/folder-hash";
import { Records } from ".";
import { RECORDS_SCHEMA_VERSION } from "./consts";

const clock = () => new Date("2026-12-04T10:00:00Z");
const run = { graphId: "research_js", name: "r1" };

function projectAt() {
	const home = mkdtempSync(join(tmpdir(), "gbench-calls-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const path = join(
		home,
		".graph-bench",
		"projects",
		folderHash(folder),
		"records.sqlite",
	);
	return { home, folder, path };
}

test("a call written at its start and changed at its end reads back whole, once per LangChain run id", () => {
	const { home, folder } = projectAt();
	const records = Records.open(folder, { home, clock });
	const seq = records.calls.add(run, {
		kind: "model",
		n: 1,
		lcRunId: "lc-1",
		node: "think",
		path: ["research", "think"],
		step: 2,
		model: "claude-haiku-4-5",
		context: [{ role: "user", parts: [{ type: "text", text: "hi" }] }],
		sentMs: 10,
		state: "answering",
		source: "live",
	});
	expect(
		records.calls.add(run, {
			kind: "model",
			n: 1,
			lcRunId: "lc-1",
			node: "think",
			path: [],
			step: 2,
			state: "answering",
			source: "live",
		}),
	).toBe(seq);
	records.calls.add(run, {
		kind: "tool",
		lcRunId: "lc-2",
		node: "tools",
		path: ["tools"],
		step: 3,
		state: "running",
		source: "live",
	});
	records.calls.update(run, seq, {
		state: "ended",
		endedMs: 900,
		usage: { input_tokens: 12, output_tokens: 3 },
	});

	const call = records.calls.get(run, 1);
	expect(call).toMatchObject({
		seq,
		state: "ended",
		endedMs: 900,
		path: ["research", "think"],
		usage: { input_tokens: 12 },
	});
	expect(records.calls.of(run).map((row) => row.kind)).toEqual([
		"model",
		"tool",
	]);
	expect(records.calls.countsOf(run)).toEqual({ calls: 1, tools: 1 });
	records.close();
});

test("a v1 database opened by the instance is upgraded in place to the current version", () => {
	const { home, folder, path } = projectAt();
	Records.open(folder, { home, clock }).close();
	const older = new Database(path);
	older.run("DROP TABLE calls");
	older.run("UPDATE schema_version SET version = 1");
	older.close();

	const records = Records.open(folder, { home, clock });
	records.calls.add(run, {
		kind: "custom",
		node: "think",
		path: ["think"],
		step: 1,
		state: "ended",
		source: "live",
	});
	expect(records.calls.of(run)).toHaveLength(1);
	records.close();
	const upgraded = new Database(path);
	expect(
		upgraded
			.query<{ version: number }, []>("SELECT version FROM schema_version")
			.get()?.version,
	).toBe(RECORDS_SCHEMA_VERSION);
	upgraded.close();
});
