import { Database } from "bun:sqlite";
import { afterAll, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import {
	type Place,
	recordsFolderOf,
	removeScratch,
	scratchFolder,
} from "./bench";
import { madeOwn } from "./given-place";

const scratch = scratchFolder();
afterAll(() => removeScratch(scratch));

const place: Place = {
	root: join(scratch, "bench"),
	home: join(scratch, "bench", "home"),
	project: join(scratch, "bench", "project"),
};
mkdirSync(place.project, { recursive: true });
mkdirSync(recordsFolderOf(place), { recursive: true });

const PROJECT = "C:\\work\\their app";
const RECORDS = "C:\\Users\\someone\\.graph-bench\\projects\\0123456789abcdef";

function recordsGiven(): Database {
	const database = new Database(":memory:");
	database.run(`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
		CREATE TABLE runs (worktree TEXT); CREATE TABLE recordings (checkout TEXT);
		CREATE TABLE versions (worktree TEXT, port INTEGER, pid INTEGER, log TEXT);
		CREATE TABLE labs (folder TEXT); CREATE TABLE experiments (setup TEXT);
		CREATE TABLE comparisons (setup TEXT); CREATE TABLE graphs (state TEXT)`);
	database.run("INSERT INTO runs VALUES (?), (NULL)", [PROJECT]);
	database.run("INSERT INTO versions VALUES (?, 47200, 4242, 'x')", [
		`${RECORDS}\\versions\\original-1`,
	]);
	database.run("INSERT INTO labs VALUES (?)", [`${RECORDS}\\labs\\one`]);
	database.run("INSERT INTO comparisons VALUES (?)", [
		JSON.stringify({ folder: `${RECORDS}\\judges\\compare-1` }),
	]);
	database.run("INSERT INTO experiments VALUES (?)", [
		JSON.stringify({ file: { path: `${PROJECT}\\steps\\desk.yaml` } }),
	]);
	database.run("INSERT INTO meta VALUES (?, '4242 1'), (?, ?)", [
		`started:${RECORDS}\\versions\\original-1`,
		"versions_in:1",
		JSON.stringify({
			serving: { original: { pid: 4242 } },
			original: { worktree: `${RECORDS}\\versions\\original-1` },
		}),
	]);
	return database;
}

const everythingIn = (database: Database) =>
	["meta", "runs", "versions", "labs", "experiments", "comparisons"]
		.map((table) =>
			JSON.stringify(database.query(`SELECT * FROM ${table}`).all()),
		)
		.join("\n");

test("no folder or process of the records given is named in their copy", () => {
	const database = recordsGiven();
	madeOwn(database, place);
	const left = everythingIn(database);
	expect(left).not.toContain("someone");
	expect(left).not.toContain("their app");
	expect(left).not.toContain("4242");
	const { folder } = database
		.query<{ folder: string }, []>("SELECT folder FROM labs")
		.get() as { folder: string };
	expect(folder).toEndWith(join("labs", "one"));
	expect(folder).toContain(scratch.split(/[\\/]/).at(-1) as string);
	const { setup } = database
		.query<{ setup: string }, []>("SELECT setup FROM comparisons")
		.get() as { setup: string };
	expect(JSON.parse(setup).folder).toEndWith("judges\\compare-1");
});
