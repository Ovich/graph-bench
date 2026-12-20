// A records database written by a newer gbench is refused, not read or migrated (see-graph#D10).
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderHash } from "../lib/folder-hash";
import { Records, RecordsTooNew } from ".";
import { RECORDS_SCHEMA_VERSION } from "./consts";

test("records from a newer schema are refused, by the writer and the reader", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-records-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock: () => new Date() });
	records.activity.add({ kind: "verb", act: false, text: "ran" });
	records.close();

	const path = join(
		home,
		".graph-bench",
		"projects",
		folderHash(folder),
		"records.sqlite",
	);
	const newer = new Database(path);
	newer.run("UPDATE schema_version SET version = version + 1");
	newer.close();

	expect(() => Records.open(folder, { home, clock: () => new Date() })).toThrow(
		RecordsTooNew,
	);
	expect(() => Records.read(folder, { home })).toThrow(
		"written by a newer gbench",
	);
});

// A v2 database (sprint 4's) is upgraded in place when the instance opens it (call-labs#D13, as G3-D10); since schema 8 its
// recorded rows are cleared (one format, recording-storage#1241).
test("v2 records are upgraded in place: the calls cleared, raw_input and the labs' tables there", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-records-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const path = join(
		home,
		".graph-bench",
		"projects",
		folderHash(folder),
		"records.sqlite",
	);
	Records.open(folder, { home, clock: () => new Date() }).close();
	const v2 = new Database(path);
	for (const table of ["labs", "variants", "tries", "reads"])
		v2.run(`DROP TABLE ${table}`);
	v2.run("ALTER TABLE calls DROP COLUMN raw_input");
	v2.run("UPDATE schema_version SET version = 2");
	v2.run(
		`INSERT INTO calls (graph_id, run_name, seq, kind, n, node, path, step, state, source) VALUES ('agent', 'r1', 1, 'model', 1, 'think', '["think"]', 1, 'ended', 'live')`,
	);
	v2.close();

	const records = Records.open(folder, { home, clock: () => new Date() });
	const run = { graphId: "agent", name: "r1" };
	expect(records.calls.get(run, 1)).toBeUndefined();
	records.calls.add(run, {
		kind: "model",
		n: 1,
		node: "think",
		path: ["think"],
		step: 1,
		state: "ended",
		source: "live",
	});
	records.calls.update(run, 1, { rawInput: [[{ role: "user" }]] });
	expect(records.calls.get(run, 1)?.rawInput).toEqual([[{ role: "user" }]]);
	records.labs.create({
		name: "warm",
		source: { from: "new" },
		folder: join(home, "labs", "warm"),
	});
	expect(records.labs.list().map((lab) => lab.name)).toEqual(["warm"]);
	records.close();

	const reopened = new Database(path);
	expect(
		reopened
			.query<{ version: number }, []>("SELECT version FROM schema_version")
			.get()?.version,
	).toBe(RECORDS_SCHEMA_VERSION);
	reopened.close();
});

// What became of the experiments of before node replay (schema 8): their tables dropped, everything else kept.
test("v8 records are upgraded in place: the old experiment tables dropped, the labs and their tries kept", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-records-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const path = join(
		home,
		".graph-bench",
		"projects",
		folderHash(folder),
		"records.sqlite",
	);
	const fresh = Records.open(folder, { home, clock: () => new Date() });
	fresh.labs.create({
		name: "warm",
		source: { from: "new" },
		folder: join(home, "labs", "warm"),
	});
	fresh.variants.add({ name: "warm", lab: "warm", snapshot: "s", changes: [] });
	fresh.tries.add({
		variant: "warm",
		round: 1,
		n: 1,
		kind: "try",
		status: "answered",
	});
	fresh.close();
	const OLD_TABLES = [
		"experiments",
		"experiment_events",
		"verdicts",
		"comparisons",
		"experiment_versions",
		"comparison_pairs",
		"calibrations",
	];
	const v8 = new Database(path);
	// a table of today's schema may take an old one's name (experiments): the old shape stands in for it
	for (const table of OLD_TABLES) {
		v8.run(`DROP TABLE IF EXISTS ${table}`);
		v8.run(`CREATE TABLE ${table} (id INTEGER, body TEXT)`);
	}
	v8.run("INSERT INTO experiments (id, body) VALUES (1, 'old')");
	v8.run("UPDATE schema_version SET version = 8");
	v8.close();

	const records = Records.open(folder, { home, clock: () => new Date() });
	expect(records.labs.list().map((lab) => lab.name)).toEqual(["warm"]);
	expect(records.tries.ofVariant("warm")).toHaveLength(1);
	records.close();
	const reopened = new Database(path);
	const tables = reopened
		.query<{ name: string }, []>(
			"SELECT name FROM sqlite_master WHERE type = 'table'",
		)
		.all()
		.map((row) => row.name);
	// gone, or made again in today's shape
	for (const table of OLD_TABLES.filter((each) => tables.includes(each)))
		expect(
			reopened
				.query<{ name: string }, []>(`PRAGMA table_info(${table})`)
				.all()
				.map((column) => column.name),
		).not.toContain("body");
	expect(tables).toContain("labs");
	expect(
		reopened
			.query<{ version: number }, []>("SELECT version FROM schema_version")
			.get()?.version,
	).toBe(RECORDS_SCHEMA_VERSION);
	reopened.close();
});
