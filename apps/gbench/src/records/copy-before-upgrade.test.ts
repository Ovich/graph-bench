// No upgrade loses rows silently: they are copied beside the records first, whatever path opens them, and a copy that
// cannot be made leaves the records byte for byte as they were.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	truncateSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scratchRepository } from "../lib/git-fixture";
import { Records, RecordsNotCopied } from ".";

const clock = () => new Date("2026-12-01T00:00:00Z");

/** Held, or collecting one would close it and fold its WAL in. */
const leftOpen: Database[] = [];

/** A project's records as an older build left them, its old experiments in its own tables, in the WAL alone when asked. */
function olderRecords(
	folder: string,
	home: string,
	options: { schema?: number; experiments?: number; inWal?: boolean } = {},
) {
	const { schema = 8, experiments = 2, inWal = false } = options;
	const records = Records.open(folder, { home, clock });
	const { recordsFolder } = records.project;
	records.runs.create({
		graphId: "agent",
		name: "r1",
		threadId: "t",
		runId: folder,
		startedBy: "graph-bench",
		byBench: true,
		worktree: folder,
		commit: "c",
	});
	records.close();
	const path = join(recordsFolder, "records.sqlite");
	const raw = new Database(path);
	raw.run("DROP TABLE experiments");
	raw.run("CREATE TABLE experiments (id INTEGER, body TEXT)");
	raw.run("UPDATE schema_version SET version = ?", [schema]);
	raw.run("PRAGMA wal_checkpoint(TRUNCATE)");
	raw.run("PRAGMA wal_autocheckpoint = 0");
	for (let id = 1; id <= experiments; id++)
		raw.run("INSERT INTO experiments VALUES (?, 'old')", [id]);
	// a connection left open keeps its rows in the WAL, as an instance that ended by its exit does
	if (inWal) leftOpen.push(raw);
	else raw.close();
	const copies = () =>
		readdirSync(recordsFolder)
			.filter((name) => name.startsWith("records-schema"))
			.sort();
	return {
		path,
		recordsFolder,
		copies,
		bytes: () =>
			[path, `${path}-wal`].map((file) =>
				// SQLite leaves an empty WAL beside records it only read
				existsSync(file) && readFileSync(file).length
					? Bun.hash(readFileSync(file)).toString()
					: "none",
			),
	};
}

function scratchProject() {
	const home = mkdtempSync(join(tmpdir(), "gbench-copy-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	return { home, folder };
}

const countIn = (path: string, table: string, readonly = true) => {
	const database = new Database(path, { readonly });
	const count = (
		database.query(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }
	).n;
	database.close();
	return count;
};

test("the client's layout: the older project under the repository's own key, opened from a worktree with no gbench.json and from main", () => {
	for (const from of ["worktree", "main"]) {
		const { scratch, main, worktree } = scratchRepository();
		const linked = worktree("fixes");
		const graph = join(main, "packages", "graph");
		const { path, recordsFolder, copies } = olderRecords(graph, scratch);
		const asked = join(from === "main" ? main : linked, "packages", "graph");
		expect(Records.keyOf(asked)).toBe(graph);
		Records.open(graph, { home: scratch, clock }).close();
		expect(copies()).toEqual(["records-schema8.sqlite"]);
		const copy = join(recordsFolder, "records-schema8.sqlite");
		expect(countIn(copy, "experiments")).toBe(2);
		expect(countIn(copy, "runs")).toBe(1);
		expect(
			new Database(copy).query("SELECT version FROM schema_version").get(),
		).toEqual({ version: 8 });
		// upgraded, its runs there
		expect(countIn(path, "experiments")).toBe(0);
		expect(countIn(path, "runs")).toBe(1);
		// a second open copies nothing again
		Records.open(graph, { home: scratch, clock }).close();
		expect(copies()).toHaveLength(1);
	}
});

test("rows that are only in the WAL are in the copy", () => {
	const { home, folder } = scratchProject();
	const { path, recordsFolder } = olderRecords(folder, home, { inWal: true });
	const alone = join(home, "main-file-alone.sqlite");
	copyFileSync(path, alone);
	// read-write, a scratch file: macOS's SQLite opens no WAL-mode file read-only without its -shm (T104 M1)
	expect(countIn(alone, "experiments", false)).toBe(0);
	Records.open(folder, { home, clock }).close();
	const copy = join(recordsFolder, "records-schema8.sqlite");
	expect(countIn(copy, "experiments")).toBe(2);
	// the copy is one file on its own, in rollback mode: no -wal or -shm to need, read-only on any system
	const header = readFileSync(copy);
	expect([header[18], header[19]]).toEqual([1, 1]);
	expect(existsSync(`${copy}-wal`)).toBe(false);
});

test("a copy that cannot be made: refused, the records byte for byte as they were, the next open works", () => {
	for (const inWal of [false, true]) {
		const { home, folder } = scratchProject();
		const { recordsFolder, copies, bytes } = olderRecords(folder, home, {
			inWal,
		});
		const before = bytes();
		const inTheWay = join(recordsFolder, "records-schema8.sqlite.partial");
		mkdirSync(join(inTheWay, "held"), { recursive: true });
		expect(() => Records.open(folder, { home, clock })).toThrow(
			RecordsNotCopied,
		);
		expect(() => Records.copyBeforeUpgrade(folder, { home })).toThrow(
			"nothing changed",
		);
		expect(bytes()).toEqual(before);
		expect(Records.read(folder, { home })?.runs.countOf("agent")).toBe(1);
		// the way free again
		rmSync(inTheWay, { recursive: true });
		Records.open(folder, { home, clock }).close();
		expect(copies()).toEqual(["records-schema8.sqlite"]);
	}
});

test("a crash between the copy and the upgrade: the next open takes the same copy; half a copy is made again", () => {
	const { home, folder } = scratchProject();
	const { recordsFolder, copies, path } = olderRecords(folder, home);
	writeFileSync(join(recordsFolder, "records-schema8.sqlite.partial"), "half");
	const made = Records.copyBeforeUpgrade(folder, { home });
	expect(made).toEqual({
		fromSchema: 8,
		path: join(recordsFolder, "records-schema8.sqlite"),
		// counted before the upgrade: after it there is nothing to count
		lost: { experiments: 2 },
	});
	expect(countIn(path, "experiments")).toBe(2);
	expect(Records.copyBeforeUpgrade(folder, { home })).toEqual(made);
	Records.open(folder, { home, clock }).close();
	expect(copies()).toEqual(["records-schema8.sqlite"]);
	expect(Records.copyBeforeUpgrade(folder, { home })).toBeUndefined();
});

test("an existing copy of another state is kept, whatever it is; the new one is beside it", () => {
	const { home, folder } = scratchProject();
	const { recordsFolder, copies, path } = olderRecords(folder, home);
	Records.copyBeforeUpgrade(folder, { home });
	const before = statSync(path);
	const first = join(recordsFolder, "records-schema8.sqlite");
	const kept = readFileSync(first).toString("base64");
	writeFileSync(join(recordsFolder, "records-schema8-2.sqlite"), "not ours");
	// the older build went on working after that copy
	const raw = new Database(path);
	raw.run("INSERT INTO experiments VALUES (3, 'later')");
	raw.close();
	// with the size and the time it had: Windows may leave both as they were
	expect(statSync(path).size).toBe(before.size);
	utimesSync(path, before.atime, before.mtime);
	Records.open(folder, { home, clock }).close();
	expect(copies()).toEqual([
		"records-schema8-2.sqlite",
		"records-schema8-3.sqlite",
		"records-schema8.sqlite",
	]);
	expect(readFileSync(first).toString("base64")).toBe(kept);
	expect(
		countIn(join(recordsFolder, "records-schema8-3.sqlite"), "experiments"),
	).toBe(3);
});

test("a copy is read back before anything is changed: one cut short on the disk, or without every row, is kept and counts for none", () => {
	const spoilt: ((copy: string) => void)[] = [
		(copy) => truncateSync(copy, statSync(copy).size - 4096),
		(copy) => {
			const raw = new Database(copy);
			raw.run("DELETE FROM experiments WHERE id = 1");
			raw.close();
		},
	];
	for (const spoil of spoilt) {
		const { home, folder } = scratchProject();
		const { recordsFolder, copies } = olderRecords(folder, home, {
			experiments: 400,
		});
		const first = join(recordsFolder, "records-schema8.sqlite");
		expect(Records.copyBeforeUpgrade(folder, { home })?.path).toBe(first);
		spoil(first);
		// its mark says it is of this very state
		Records.open(folder, { home, clock }).close();
		expect(copies()).toEqual([
			"records-schema8-2.sqlite",
			"records-schema8.sqlite",
		]);
		expect(
			countIn(join(recordsFolder, "records-schema8-2.sqlite"), "experiments"),
		).toBe(400);
	}
});

test("an upgrade that drops no row makes no copy; one that clears the records of before schema 8 does", () => {
	const empty = scratchProject();
	const ofEmpty = olderRecords(empty.folder, empty.home, { experiments: 0 });
	Records.open(empty.folder, { ...empty, clock }).close();
	expect(ofEmpty.copies()).toEqual([]);
	expect(countIn(ofEmpty.path, "runs")).toBe(1);
	const old = scratchProject();
	const ofOld = olderRecords(old.folder, old.home, {
		schema: 7,
		experiments: 0,
	});
	Records.open(old.folder, { ...old, clock }).close();
	expect(ofOld.copies()).toEqual(["records-schema7.sqlite"]);
	expect(countIn(ofOld.path, "runs")).toBe(0);
	expect(
		countIn(join(ofOld.recordsFolder, "records-schema7.sqlite"), "runs"),
	).toBe(1);
});
