// A start that cannot be made is said at once, by its cause (V2-15): records of a newer gbench refuse it before anything
// is spawned; what an instance said it was busy with never outlives its process.
import { Database } from "bun:sqlite";
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderHash } from "../lib/folder-hash";
import { Records, RecordsTooNew } from "../records";
import { Instance } from ".";
import { busyWithOf, writeBusyWith } from "./instance-record";

const scratch = mkdtempSync(join(tmpdir(), "gbench-start-faults-"));
const before = process.env.GBENCH_HOME;
process.env.GBENCH_HOME = join(scratch, "bench");
afterAll(() => {
	if (before === undefined) delete process.env.GBENCH_HOME;
	else process.env.GBENCH_HOME = before;
});

test("records of a newer gbench: refused by their class at once, nothing started", async () => {
	const folder = join(scratch, "newer");
	mkdirSync(folder);
	Records.open(folder, { clock: () => new Date() }).close();
	const path = join(
		scratch,
		"bench",
		"projects",
		folderHash(folder),
		"records.sqlite",
	);
	const newer = new Database(path);
	newer.run("UPDATE schema_version SET version = version + 1");
	newer.close();
	const askedAt = performance.now();
	await expect(Instance.startOrJoin(folder)).rejects.toBeInstanceOf(
		RecordsTooNew,
	);
	expect(performance.now() - askedAt).toBeLessThan(2_000);
	expect(readdirSync(join(scratch, "bench", "instances"))).not.toContain(
		`${folderHash(folder)}.json`,
	);
});

test("a busy line a process that has ended wrote is not said, and is cleared", () => {
	const folder = join(scratch, "busy");
	mkdirSync(join(scratch, "bench", "instances"), { recursive: true });
	writeBusyWith(folder, "starting: reading its records");
	expect(busyWithOf(folder, process.pid)).toBe("starting: reading its records");
	const path = join(
		scratch,
		"bench",
		"instances",
		`${folderHash(folder)}.busy.json`,
	);
	writeFileSync(
		path,
		JSON.stringify({
			pid: 2_147_483_000,
			what: "starting: reading its records",
		}),
	);
	expect(busyWithOf(folder, 2_147_483_000)).toBeUndefined();
	expect(readdirSync(join(scratch, "bench", "instances"))).not.toContain(
		`${folderHash(folder)}.busy.json`,
	);
});
