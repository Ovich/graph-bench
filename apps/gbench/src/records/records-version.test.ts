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
