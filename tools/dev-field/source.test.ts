import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openSource, openSourceReadOnly } from "./source";

const scratch = () => mkdtempSync(join(tmpdir(), "dev-field-"));
/**
 * Every file of a folder: its name, size, mtime and content hash. The `-shm` is the one exception, by SQLite's design:
 * any WAL reader, a read-only one too, takes its read mark in that shared-memory index (no data, no mtime change), so
 * only its name and size are compared.
 */
const fingerprint = (folder: string) =>
	readdirSync(folder)
		.sort()
		.map((name) => {
			const path = join(folder, name);
			if (name.endsWith("-shm")) return `${name}:${statSync(path).size}`;
			const bytes = readFileSync(path);
			return `${name}:${statSync(path).size}:${statSync(path).mtimeMs}:${createHash("sha256").update(bytes).digest("hex")}`;
		});
const rowsOf = (folder: string) => {
	const database = new Database(join(folder, "records.sqlite"));
	try {
		return database
			.query<{ n: number }, []>("SELECT n FROM t ORDER BY n")
			.all()
			.map((row) => row.n);
	} finally {
		database.close();
	}
};

test("a live WAL writer's folder is snapshotted through a read-only connection and left byte-identical", () => {
	const root = scratch();
	const source = join(root, "source");
	mkdirSync(source);
	const writer = new Database(join(source, "records.sqlite"));
	writer.run("PRAGMA journal_mode = WAL");
	writer.run("CREATE TABLE t (n INTEGER)");
	writer.run("INSERT INTO t VALUES (1), (2)");
	const reader = openSource(source);
	try {
		const before = fingerprint(source);
		reader.snapshotInto(join(root, "snap-1"));
		expect(reader.mode).toBe("backup");
		expect(rowsOf(join(root, "snap-1"))).toEqual([1, 2]);
		expect(fingerprint(source)).toEqual(before);
		expect(reader.changed()).toBe(false);

		writer.run("INSERT INTO t VALUES (3)");
		expect(reader.changed()).toBe(true);
		const afterWrite = fingerprint(source);
		reader.snapshotInto(join(root, "snap-2"));
		expect(rowsOf(join(root, "snap-2"))).toEqual([1, 2, 3]);
		// only the writer's own insert changed the source, never the viewer
		expect(fingerprint(source)).toEqual(afterWrite);
		expect(readdirSync(source).sort()).toEqual([
			"records.sqlite",
			"records.sqlite-shm",
			"records.sqlite-wal",
		]);
	} finally {
		reader.close();
		writer.close();
		rmSync(root, { recursive: true, force: true });
	}
});

test("a source with no WAL files is copied, never opened", () => {
	const root = scratch();
	const source = join(root, "source");
	mkdirSync(source);
	const writer = new Database(join(source, "records.sqlite"));
	writer.run("CREATE TABLE t (n INTEGER)");
	writer.run("INSERT INTO t VALUES (7)");
	writer.close();
	const before = fingerprint(source);
	const reader = openSource(source);
	try {
		reader.snapshotInto(join(root, "snap"));
		expect(reader.mode).toBe("copy");
		expect(rowsOf(join(root, "snap"))).toEqual([7]);
		expect(fingerprint(source)).toEqual(before);
	} finally {
		reader.close();
		rmSync(root, { recursive: true, force: true });
	}
});

test("the source connection is read-only: a write is refused", () => {
	const root = scratch();
	const file = join(root, "records.sqlite");
	const made = new Database(file);
	made.run("CREATE TABLE t (n INTEGER)");
	made.close();
	const readOnly = openSourceReadOnly(file);
	try {
		expect(() => readOnly.run("INSERT INTO t VALUES (1)")).toThrow(/readonly/i);
		expect(() => readOnly.run("PRAGMA wal_checkpoint(TRUNCATE)")).not.toThrow();
	} finally {
		readOnly.close();
		rmSync(root, { recursive: true, force: true });
	}
});

test("the viewer's source code opens the source database in one place, read-only", () => {
	const dir = import.meta.dir;
	const files = readdirSync(dir).filter(
		(name) => name.endsWith(".ts") && !name.endsWith(".test.ts"),
	);
	const opens = files.flatMap((name) =>
		[
			...readFileSync(join(dir, name), "utf8").matchAll(
				/new Database\(([^)]*)\)/g,
			),
		].map((m) => `${name}: ${m[1]}`),
	);
	expect(opens).toEqual(["source.ts: file, { readonly: true, strict: true }"]);
});
