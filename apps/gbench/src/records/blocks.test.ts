// Blocks (recording-storage#1241): every value kind reads back byte for byte, items shared across values are stored
// once, a sweep removes only what no frame references, and the upgrade to schema 8 clears what came before and says so.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderHash } from "../lib/folder-hash";
import { CLEARED_BEFORE_BLOCKS, Records } from ".";
import { blocksOf, forgetRecentBlocks } from "./blocks";
import { RECORDS_SCHEMA_VERSION } from "./consts";

function freshRecords() {
	const home = mkdtempSync(join(tmpdir(), "gbench-blocks-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const path = join(
		home,
		".graph-bench",
		"projects",
		folderHash(folder),
		"records.sqlite",
	);
	const open = () => Records.open(folder, { home, clock: () => new Date() });
	return { open, path };
}

const system = { role: "system", content: "You are a careful reviewer." };
const ask = (text: string) => ({
	role: "user",
	content: [{ type: "text", text }],
});
const context = [system, ask("first"), { role: "assistant", content: "ok" }];
const rawInput = [[{ lc: 1, type: "constructor", kwargs: { content: "raw" } }]];
const oddValues = {
	nested: { list: [1, "two", { three: [3] }, [4, [5]], null, true] },
	marker: { $b: "not a block" },
	literal: { $o: 1 },
	empty: [],
	unicode: ["é ✓  ", '\\"quoted"'],
};

test("every value kind reads back byte for byte", () => {
	const { open, path } = freshRecords();
	const records = open();
	const run = { graphId: "g", name: "r1" };
	records.runs.create({
		graphId: "g",
		name: "r1",
		threadId: "t",
		runId: "u",
		startedBy: "test",
		byBench: true,
		input: { messages: context, case: "x".repeat(1000) },
		worktree: "",
		commit: "",
		values: oddValues,
	});
	const seq = records.calls.add(run, {
		kind: "model",
		n: 1,
		node: "review",
		path: ["review"],
		step: 1,
		context,
		rawInput,
		state: "ended",
		source: "live",
	});
	records.state.addCheckpoint(run, {
		namespace: "",
		checkpointId: "c1",
		step: 1,
		next: [],
		values: {
			conversation: context,
			odd: oddValues,
			plain: "text",
			none: null,
		},
		createdAt: new Date().toISOString(),
	});
	records.variants.add({
		name: "v1",
		lab: "lab",
		snapshot: "s",
		changes: [],
		request: { system: [{ type: "text", text: "sys" }], messages: context },
	});

	const variantFrame = new Database(path, { readonly: true })
		.query<{ request: string }, []>("SELECT request FROM variants")
		.get()?.request;
	expect(variantFrame).toContain('{"$b":"');

	const call = records.calls.get(run, 1);
	expect(JSON.stringify(call?.context)).toBe(JSON.stringify(context));
	expect(JSON.stringify(call?.rawInput)).toBe(JSON.stringify(rawInput));
	expect(seq).toBe(1);
	const stored = records.runs.get(run);
	expect(JSON.stringify(stored?.input)).toBe(
		JSON.stringify({ messages: context, case: "x".repeat(1000) }),
	);
	expect(JSON.stringify(stored?.values)).toBe(JSON.stringify(oddValues));
	const state = records.state.checkpointsOf(run)[0];
	expect(JSON.stringify(state?.values)).toBe(
		JSON.stringify({
			conversation: context,
			odd: oddValues,
			plain: "text",
			none: null,
		}),
	);
	records.close();
});

test("an item shared by a call, a run, the state and a variant is one block", () => {
	const { open, path } = freshRecords();
	const records = open();
	const run = { graphId: "g", name: "r1" };
	records.calls.add(run, {
		kind: "model",
		n: 1,
		node: "a",
		path: ["a"],
		step: 1,
		context: [system],
		state: "ended",
		source: "live",
	});
	records.calls.add(run, {
		kind: "model",
		n: 2,
		node: "a",
		path: ["a"],
		step: 2,
		context: [system, ask("second")],
		state: "ended",
		source: "live",
	});
	records.close();
	const database = new Database(path, { readonly: true });
	const id = new Bun.CryptoHasher("sha256")
		.update(JSON.stringify(system))
		.digest("hex");
	expect(
		database
			.query<{ held: number }, [string]>(
				"SELECT COUNT(*) AS held FROM blocks WHERE id = ?",
			)
			.get(id)?.held,
	).toBe(1);
	expect(
		database.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM blocks").get()
			?.n,
	).toBe(2);
	database.close();
});

test("a sweep removes the blocks no frame references, never one that is referenced", () => {
	const { open, path } = freshRecords();
	const records = open();
	const run = { graphId: "g", name: "r1" };
	const kept = { graphId: "g", name: "r2" };
	for (const [ref, text] of [
		[run, "only in r1"],
		[kept, "only in r2"],
	] as const)
		records.calls.add(ref, {
			kind: "model",
			n: 1,
			node: "a",
			path: ["a"],
			step: 1,
			context: [system, ask(text)],
			state: "ended",
			source: "live",
		});
	const raw = new Database(path);
	raw.run("DELETE FROM calls WHERE run_name = 'r1'");
	raw.close();
	expect(records.sweepBlocks()).toBe(1);
	expect(records.sweepBlocks()).toBe(0);
	expect(JSON.stringify(records.calls.get(kept, 1)?.context)).toBe(
		JSON.stringify([system, ask("only in r2")]),
	);
	records.purgeEverything();
	const after = new Database(path, { readonly: true });
	expect(
		after.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM blocks").get()?.n,
	).toBe(0);
	after.close();
	// a block written again after the purge is stored again, not skipped as already held
	records.calls.add(kept, {
		kind: "model",
		n: 1,
		node: "a",
		path: ["a"],
		step: 1,
		context: [system, ask("only in r2")],
		state: "ended",
		source: "live",
	});
	expect(JSON.stringify(records.calls.get(kept, 1)?.context)).toBe(
		JSON.stringify([system, ask("only in r2")]),
	);
	records.close();
});

test("the upgrade to schema 8 clears what was recorded before blocks and says so once", () => {
	const { open, path } = freshRecords();
	const records = open();
	records.servers.upsert({
		url: "http://127.0.0.1:2024",
		language: "js",
		state: "up",
	});
	records.close();
	const v7 = new Database(path);
	v7.run("DROP TABLE blocks");
	v7.run("ALTER TABLE variants DROP COLUMN request");
	v7.run("UPDATE schema_version SET version = 7");
	v7.run(
		`INSERT INTO runs (graph_id, name, thread_id, run_id, started_by, by_bench, worktree, commit_sha, status, started_at, input)
		VALUES ('g', 'r1', 't', 'u', 'test', 1, '', '', 'done', '2026-12-09T00:00:00Z', '{"messages":[]}')`,
	);
	v7.run(
		`INSERT INTO calls (graph_id, run_name, seq, kind, n, node, path, step, state, source, context) VALUES ('g', 'r1', 1, 'model', 1, 'a', '["a"]', 1, 'ended', 'live', '[{"role":"user","content":"old"}]')`,
	);
	v7.close();

	const upgraded = open();
	expect(upgraded.runs.list({ limit: 10 })).toEqual([]);
	expect(upgraded.servers.list().map((server) => server.url)).toEqual([
		"http://127.0.0.1:2024",
	]);
	const said = upgraded.activity
		.tail(10)
		.filter((row) => row.text === CLEARED_BEFORE_BLOCKS);
	expect(said).toHaveLength(1);
	upgraded.close();

	const again = open();
	expect(
		again.activity.tail(10).filter((row) => row.text === CLEARED_BEFORE_BLOCKS),
	).toHaveLength(1);
	again.close();
});

/** A bare blocks table, as records makes it, for the module's own checks. */
function bareBlocks() {
	const database = new Database(":memory:");
	database.run(
		"CREATE TABLE blocks (id TEXT PRIMARY KEY, bytes TEXT NOT NULL) WITHOUT ROWID",
	);
	return { database, blocks: blocksOf(database) };
}

test("a frame whose block is gone throws, naming the block", () => {
	const { database, blocks } = bareBlocks();
	const frame = blocks.store([{ role: "user", content: "kept once" }]);
	const [id] = blocks.idsOf(frame);
	database.run("DELETE FROM blocks");
	forgetRecentBlocks(database);
	expect(() => blocksOf(database).load(frame)).toThrow(
		`records: block ${id} is missing`,
	);
});

test("a literal that looks like a reference is never read as one", () => {
	const { database, blocks } = bareBlocks();
	const lookalike = "a".repeat(64);
	database.run("INSERT INTO blocks (id, bytes) VALUES (?, '\"stray\"')", [
		lookalike,
	]);
	const value = { marker: { $b: lookalike }, list: ["real"] };
	const frame = blocks.store(value);
	expect(frame).toContain(`{"$o":{"$b":"${lookalike}"}}`);
	expect(blocks.idsOf(frame)).not.toContain(lookalike);
	expect(blocks.load(frame)).toEqual(value);
});

test("an upgrade cut before its version's stamp runs its clear again", () => {
	const { open, path } = freshRecords();
	open().close();
	// the state a crash between the tables' creation and the stamp leaves: the schema-8 tables there, the version still 7
	const cut = new Database(path);
	cut.run("UPDATE schema_version SET version = 7");
	cut.run(
		`INSERT INTO calls (graph_id, run_name, seq, kind, n, node, path, step, state, source, context) VALUES ('g', 'r1', 1, 'model', 1, 'a', '["a"]', 1, 'ended', 'live', '[{"role":"user","content":"old"}]')`,
	);
	cut.close();
	const upgraded = open();
	expect(upgraded.clearedBeforeBlocks).toBe(true);
	upgraded.close();
	const after = new Database(path, { readonly: true });
	expect(
		after
			.query<{ v: number }, []>("SELECT version AS v FROM schema_version")
			.get()?.v,
	).toBe(RECORDS_SCHEMA_VERSION);
	expect(
		after.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM calls").get()?.n,
	).toBe(0);
	after.close();
});
