// A kept reading is made once between two writes and never outlives one, whoever wrote.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keptUntilWrite } from "./kept-readings";

test("a reading is made again after any write, this connection's or another's, and not before", () => {
	const path = join(
		mkdtempSync(join(tmpdir(), "gbench-kept-")),
		"records.sqlite",
	);
	const database = new Database(path, { create: true });
	database.run("PRAGMA journal_mode = WAL");
	database.run("CREATE TABLE t (n INTEGER)");
	let made = 0;
	const count = () =>
		keptUntilWrite(database, "count", () => {
			made++;
			return database
				.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM t")
				.get()?.n;
		});
	expect([count(), count(), made]).toEqual([0, 0, 1]);
	database.run("INSERT INTO t VALUES (1)");
	expect([count(), count(), made]).toEqual([1, 1, 2]);
	const other = new Database(path);
	other.run("INSERT INTO t VALUES (2)");
	expect([count(), made]).toEqual([2, 3]);
	// an update in place, and a delete
	database.run("UPDATE t SET n = 3 WHERE n = 1");
	expect([count(), made]).toEqual([2, 4]);
	database.run("DELETE FROM t");
	expect([count(), made]).toEqual([0, 5]);
	expect(keptUntilWrite(database, "other name", () => "another")).toBe(
		"another",
	);
	other.close();
	database.close();
});
