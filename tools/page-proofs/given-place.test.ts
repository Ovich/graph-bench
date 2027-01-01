import { Database } from "bun:sqlite";
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { join, posix, win32 } from "node:path";
import { settledRunsUnkept } from "../../apps/gbench/src/cost/reading";
import { Records } from "../../apps/gbench/src/records";
import type { RecordsReader } from "../../apps/gbench/src/records/reader";
import {
	type Place,
	recordsFolderOf,
	removeScratch,
	scratchFolder,
} from "./bench";
import { givenPlace, madeOwn } from "./given-place";

const scratch = scratchFolder();
afterAll(() => removeScratch(scratch));

const place: Place = {
	root: join(scratch, "bench"),
	home: join(scratch, "bench", "home"),
	project: join(scratch, "bench", "project"),
};
mkdirSync(place.project, { recursive: true });
mkdirSync(recordsFolderOf(place), { recursive: true });

/** Records keep the separators of the system they come from, whichever this one is. */
const GIVEN = {
	Windows: {
		project: "C:\\work\\their app",
		records: "C:\\Users\\someone\\.graph-bench\\projects\\0123456789abcdef",
		under: win32.join,
	},
	POSIX: {
		project: "/work/their app",
		records: "/home/someone/.graph-bench/projects/0123456789abcdef",
		under: posix.join,
	},
};
type Given = (typeof GIVEN)["Windows"];

function recordsGiven({ project, records, under }: Given): Database {
	const database = new Database(":memory:");
	database.run(`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
		CREATE TABLE runs (worktree TEXT); CREATE TABLE recordings (checkout TEXT);
		CREATE TABLE versions (worktree TEXT, port INTEGER, pid INTEGER, log TEXT);
		CREATE TABLE labs (folder TEXT); CREATE TABLE experiments (setup TEXT);
		CREATE TABLE comparisons (setup TEXT); CREATE TABLE graphs (state TEXT)`);
	database.run("INSERT INTO runs VALUES (?), (NULL)", [project]);
	database.run("INSERT INTO versions VALUES (?, 47200, 4242, 'x')", [
		under(records, "versions", "original-1"),
	]);
	database.run("INSERT INTO labs VALUES (?)", [under(records, "labs", "one")]);
	database.run("INSERT INTO comparisons VALUES (?)", [
		JSON.stringify({ folder: under(records, "judges", "compare-1") }),
	]);
	database.run("INSERT INTO experiments VALUES (?)", [
		JSON.stringify({ file: { path: under(project, "steps", "desk.yaml") } }),
	]);
	database.run("INSERT INTO meta VALUES (?, '4242 1'), (?, ?)", [
		`started:${under(records, "versions", "original-1")}`,
		"versions_in:1",
		JSON.stringify({
			serving: { original: { pid: 4242 } },
			original: { worktree: under(records, "versions", "original-1") },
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

test.each(Object.entries(GIVEN))(
	"no folder or process of the records given is named in their copy: %s",
	(_, given) => {
		const database = recordsGiven(given);
		madeOwn(database, place);
		const left = everythingIn(database);
		expect(left).not.toContain("someone");
		expect(left).not.toContain("their app");
		expect(left).not.toContain("4242");
		const { folder } = database
			.query<{ folder: string }, []>("SELECT folder FROM labs")
			.get() as { folder: string };
		expect(folder).toEndWith(given.under("labs", "one"));
		expect(folder).toContain(scratch.split(/[\\/]/).at(-1) as string);
		const { setup } = database
			.query<{ setup: string }, []>("SELECT setup FROM comparisons")
			.get() as { setup: string };
		expect(JSON.parse(setup).folder).toEndWith(
			given.under("judges", "compare-1"),
		);
	},
);

test("no run is priced again in a copy whose project lacks the prices its dollars were kept at", () => {
	const folder = mkdtempSync(join(scratch, "theirs-"));
	const home = join(folder, "home");
	const records = Records.open(folder, { home, clock: () => new Date() });
	const OLD = "2026-01-01T00:00:00.000Z";
	const NEW = "2026-01-02T00:00:00.000Z";
	for (const [runId, endedAt] of [
		["before-their-prices", OLD],
		["one", NEW],
		["two", NEW],
	] as const)
		records.runs.create({
			graphId: "desk",
			name: runId,
			threadId: "t",
			runId,
			startedBy: "graph-bench",
			byBench: true,
			worktree: folder,
			commit: "",
			status: "success",
			startedAt: endedAt,
			endedAt,
		});
	records.runDollars.keep("before-their-prices", 1, "older prices");
	records.runDollars.keep("one", 2, "their own prices");
	records.runDollars.keep("two", 3, "their own prices");
	const { recordsFolder: given } = records.project;
	records.close();

	const place = givenPlace(
		given,
		undefined,
		mkdtempSync(join(scratch, "copy-")),
	);

	const copy = Records.readHome(
		recordsFolderOf(place),
		place.project,
	) as RecordsReader;
	try {
		const { prices, runs } = settledRunsUnkept(copy, OLD);
		// a real start would price that one again too
		expect(runs.map(({ runId }) => runId)).toEqual(["before-their-prices"]);
		expect([...copy.runDollars.pricedAt(prices)]).toEqual([
			["one", 2],
			["two", 3],
		]);
	} finally {
		copy.close();
	}
});
