// Going back to 0.4.24 stays possible (page-apart#D9): records of schema 12 opened by this build, then by 0.4.24 again,
// which opens them, writes in them, and leaves what this build reads next. No 0.4.24 is there to run: its own statements
// are, each as it sent it, in `statements-of-0-4-24.fixture.json` (`opens`: all those of an open, in order; `writes`: one
// of each kind an experiment from its start to its end sends).
import { Database, type SQLQueryBindings } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from ".";
import { caseMarkOf, versionMarkOf } from "./change-topics";
import { openReader, type RecordsReader } from "./reader";
import { opens, writes } from "./statements-of-0-4-24.fixture.json";

/** The newest schema 0.4.24 opens: it refuses a newer one. */
const NEWEST_IT_OPENS = 13;
const clock = () => new Date("2027-01-01T10:00:00Z");

interface Statement {
	sql: string;
	params?: SQLQueryBindings[];
}
const sent = (database: Database, statements: readonly Statement[]): void => {
	for (const { sql, params = [] } of statements)
		if (/^\s*(SELECT|PRAGMA)/i.test(sql)) database.query(sql).all(...params);
		else database.run(sql, params);
};
const isOf = (table: string) => (statement: Statement) =>
	new RegExp(`^\\s*INSERT INTO ${table} `).test(statement.sql);

/** A project's records as 0.4.24 left them on schema 12, one experiment in them: nothing this build adds at an open. */
function recordsOfSchema12() {
	const home = mkdtempSync(join(tmpdir(), "gbench-going-back-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const made = Records.open(folder, { home, clock });
	const file = join(made.project.recordsFolder, "records.sqlite");
	made.close();
	const older = new Database(file);
	const added = older
		.query<{ name: string }, []>(
			"SELECT name FROM sqlite_master WHERE type = 'trigger'",
		)
		.all();
	for (const { name } of added) older.run(`DROP TRIGGER ${name}`);
	for (const table of ["now", "table_marks"]) older.run(`DROP TABLE ${table}`);
	older.run("DROP INDEX samples_by_case");
	sent(older, opens as Statement[]);
	older.run("DROP TABLE graph_structures");
	older.run("UPDATE schema_version SET version = 12");
	sent(older, (writes as Statement[]).filter(isOf("experiments")));
	older.close();
	return { home, folder, file };
}

test("records of schema 12, opened by this build, are opened and written by 0.4.24, and what it wrote is read next", () => {
	const { home, folder, file } = recordsOfSchema12();
	const upgraded = Records.open(folder, { home, clock });
	expect(upgraded.experiments.list()).toHaveLength(1);
	upgraded.now.keepLine("", { doing: "v1: 1 of 2", out: [], before: 0 });
	upgraded.activity.add({ kind: "event", act: false, text: "of this build" });
	upgraded.close();

	const back = new Database(file);
	const { version } = back
		.query<{ version: number }, []>("SELECT version FROM schema_version")
		.get() as { version: number };
	expect(version).toBeLessThanOrEqual(NEWEST_IT_OPENS);
	sent(back, opens as Statement[]);
	// it reads what this build wrote, and passes over what it does not know
	expect(back.query("SELECT text FROM activity").all()).toEqual([
		{ text: "of this build" },
	]);

	// this build's own counts move with each write of the older one: what was read before is not taken for what is there
	const reader = openReader(file, {
		checkout: folder,
		project: folder,
	}) as RecordsReader;
	const marks = () => [
		reader.runsMadeMark(),
		reader.everyMark()?.get(caseMarkOf("shop", "r10")),
		reader.everyMark()?.get(versionMarkOf("v1")),
	];
	const before = marks();
	sent(back, writes as Statement[]);
	back.close();
	const after = marks();
	for (const [at, mark] of after.entries()) expect(mark).not.toBe(before[at]);
	expect(reader.runs.list({ limit: 10 }).map(({ name }) => name)).toEqual([
		"r9",
	]);
	reader.close();

	const again = Records.open(folder, { home, clock });
	expect(again.experiments.list()).toHaveLength(2);
	expect(again.versions.get("v1")?.ref).toBe("sooner");
	expect(again.cases.list().map(({ name }) => name)).toEqual(["r10"]);
	expect(again.activity.tail(5).map(({ text }) => text)).toEqual([
		"of this build",
		"a row",
	]);
	again.close();
});
