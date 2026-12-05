// A records database written by a newer gbench is refused, not read or migrated (see-graph#D10).
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderHash } from "../lib/folder-hash";
import { Records, RecordsTooNew } from ".";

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

// A v2 database (sprint 4's) is upgraded in place to v3 when the instance opens it (call-labs#D13, as G3-D10).
test("v2 records are upgraded in place: the calls keep their rows and gain raw_input, the labs' tables exist", () => {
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
	expect(records.calls.get(run, 1)?.node).toBe("think");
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
	).toBe(3);
	reopened.close();
});
