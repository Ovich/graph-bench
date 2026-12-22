// T59a: the disk the bench keeps is bounded: what a start drops, said once with the space freed; what purge names and removes.
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { clock, folderWith, NOW } from "../calls/capture-fixture-files";
import { Records } from "../records";
import { purgeVerb } from "./purge-verb";
import { dropUnusedOnDisk } from "./unused-on-disk";

const DAY_MS = 86_400_000;

/** A file of `bytes` at `path`, last written `days` before NOW. */
function aged(path: string, bytes: number, days: number): void {
	writeFileSync(path, "x".repeat(bytes));
	const at = new Date(NOW - days * DAY_MS);
	utimesSync(path, at, at);
}

test("a gather's copies: kept 29 days, removed at the start past 30, said once with the space freed", () => {
	const { records, folder } = folderWith();
	const context = { folder, clock, authHeader: undefined, records };
	const copies = Records.checkoutCopiesOf(records.project.recordsFolder);
	mkdirSync(join(copies, "old-1234"), { recursive: true });
	aged(join(copies, "recent-5678.sqlite"), 1_000, 29);
	aged(join(copies, "old-1234.sqlite"), 2_048, 31);
	aged(join(copies, "old-1234", "labs.txt"), 2_048, 31);
	utimesSync(
		join(copies, "old-1234"),
		new Date(NOW - 31 * DAY_MS),
		new Date(NOW - 31 * DAY_MS),
	);
	dropUnusedOnDisk(context);
	expect(existsSync(join(copies, "recent-5678.sqlite"))).toBe(true);
	expect(existsSync(join(copies, "old-1234.sqlite"))).toBe(false);
	expect(existsSync(join(copies, "old-1234"))).toBe(false);
	expect(Records.takeSaidOnce(records.project.recordsFolder)).toBe(
		"freed 4 KB at the bench's start: the copies gathers made 30 days ago and more (4 KB)",
	);
	expect(Records.takeSaidOnce(records.project.recordsFolder)).toBeUndefined();
	// nothing more to drop: nothing said
	dropUnusedOnDisk(context);
	expect(Records.takeSaidOnce(records.project.recordsFolder)).toBeUndefined();
});

test("a gather's copies: a plain purge names them with their size, purge --all removes them", async () => {
	const { records, folder } = folderWith();
	const notes: string[] = [];
	const context = { folder, clock, authHeader: undefined, records, notes };
	const copies = Records.checkoutCopiesOf(records.project.recordsFolder);
	mkdirSync(copies, { recursive: true });
	aged(join(copies, "one-1234.sqlite"), 3_072, 1);
	await purgeVerb(context, { verb: "purge", args: [], flags: {}, folder: "" });
	expect(notes).toContain(
		`not purged: ${copies} (3 KB), the records of each checkout as a gather found them; removed 30 days after it, or by gbench purge --all`,
	);
	const all = await purgeVerb(context, {
		verb: "purge",
		args: [],
		flags: { all: true, ok: "all of it" },
		folder: "",
	});
	expect(all.text).toContain(`removed ${copies}, kept by a gather`);
	expect(existsSync(copies)).toBe(false);
});
