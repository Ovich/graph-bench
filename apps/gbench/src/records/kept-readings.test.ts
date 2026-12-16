// A kept reading is made once between two writes and never outlives one, whoever wrote.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { broughtForward, changeMarkOf, keptUntilWrite } from "./kept-readings";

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

test("a reading brought forward is told the variants touched, and is made whole where rows went, another wrote, or a transaction may be undone", () => {
	const path = join(
		mkdtempSync(join(tmpdir(), "gbench-forward-")),
		"records.sqlite",
	);
	const database = new Database(path, { create: true });
	database.run(`PRAGMA journal_mode = WAL;
		CREATE TABLE tries (variant TEXT, status TEXT); CREATE TABLE grades (variant TEXT); CREATE TABLE verdicts (variant TEXT);
		CREATE TABLE variants (name TEXT); CREATE TABLE labs (name TEXT, error TEXT, spent REAL);
		INSERT INTO labs VALUES ('a', NULL, 0);`);
	const made: string[] = [];
	const read = () =>
		broughtForward<string[]>(
			database,
			"names",
			() => {
				made.push("whole");
				return database
					.query<{ variant: string }, []>("SELECT variant FROM tries")
					.all()
					.map((row) => row.variant);
			},
			(held, touched) => {
				made.push([...touched].join());
				return [...new Set([...held, ...touched])];
			},
		);
	const after = (write: string) => {
		made.length = 0;
		database.run(write);
		read();
		return made.join(" ");
	};
	const mark = changeMarkOf(database);
	read();
	// its own log is no write: the page's live feed would tick at each look
	expect(changeMarkOf(database)).toBe(mark);
	expect(
		after("INSERT INTO tries VALUES ('a', 'sending'), ('b', 'sending')"),
	).toBe("a,b");
	expect(
		after("UPDATE tries SET status = 'answered' WHERE variant = 'a'"),
	).toBe("a");
	expect(after("INSERT INTO grades VALUES ('b'), (NULL)")).toBe("b");
	expect(after("UPDATE labs SET spent = 1")).toBe("");
	expect(after("UPDATE labs SET error = '400'")).toBe("a");
	expect(after("DELETE FROM tries WHERE variant = 'b'")).toBe("whole");
	expect(read()).toEqual(["a"]);
	const other = new Database(path);
	other.run("INSERT INTO tries VALUES ('c', 'answered')");
	other.close();
	expect(after("INSERT INTO verdicts VALUES ('a')")).toBe("whole");
	expect(read()).toEqual(["a", "c"]);
	// read inside a transaction that is undone: not kept, and the writes after it are all seen
	expect(() =>
		database.transaction(() => {
			database.run("INSERT INTO tries VALUES ('d', 'sending')");
			expect(read()).toEqual(["a", "c", "d"]);
			throw new Error("undone");
		})(),
	).toThrow("undone");
	expect(read()).toEqual(["a", "c"]);
	expect(after("INSERT INTO tries VALUES ('e', 'sending')")).toBe("e");
	expect(read()).toEqual(["a", "c", "e"]);
	database.close();
});
