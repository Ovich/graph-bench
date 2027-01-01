// A copy of records given to a proof (dev tooling, never shipped), to be served without touching what they came from: the
// records are only read, nothing they name is reached. The servers they knew are forgotten, their processes above all: a
// bench ends those its records name.
import { Database } from "bun:sqlite";
import {
	cpSync,
	existsSync,
	mkdirSync,
	readdirSync,
	realpathSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { CostReading, pricesMarkOf } from "../../apps/gbench/src/cost/reading";
import { git } from "../../apps/gbench/src/lib/git-fixture";
import { type Place, recordsFolderOf } from "./bench";
import { standInSettled } from "./generated-place";

const RECORDS_FILE = "records.sqlite";
/** Beside the records and read by no page: the versions' code and what the hook wrote. */
const LEFT_OUT = new Set(["versions", "capture"]);

/** The project the records are of: a clone of `project`, its versions' commits with it; a repository of one file, with none. */
function projectMade(folder: string, project: string | undefined): void {
	mkdirSync(folder);
	git(folder, "init", "-q", "-b", "proof");
	if (project) {
		git(folder, "fetch", "-q", resolve(project), "+refs/*:refs/given/*");
		git(folder, "fetch", "-q", resolve(project), "HEAD");
		git(folder, "reset", "-q", "--hard", "FETCH_HEAD");
		return;
	}
	writeFileSync(join(folder, "readme.md"), "The project of a proof\n");
	git(folder, "add", ".");
	git(folder, "commit", "-qm", "the project");
}

/** Where the records name a folder or a process the bench acts on; what a run said or was given stays as it was. */
const ACTED_ON = [
	["runs", "worktree"],
	["recordings", "checkout"],
	["checkout_graphs", "checkout"],
	["versions", "worktree"],
	["labs", "folder"],
	["experiments", "setup"],
	["comparisons", "setup"],
	["meta", "key"],
	["meta", "value"],
] as const;
/** Those that hold a folder and nothing else. */
const FOLDERS = ACTED_ON.filter(
	([, column]) => !["setup", "key", "value"].includes(column),
);
/** A project's records folder in a bench's home, in a path as it is or inside JSON, at any depth of quoting. */
const A_RECORDS_FOLDER =
	/(?:[A-Za-z]:|(?<![\w.])[\\/])[^"'\n:*?<>|]*?[\\/]projects[\\/]+[0-9a-f]{16}(?![0-9a-f])/g;

const asInJson = (path: string) => JSON.stringify(path).slice(1, -1);

/** Every folder the records act on becomes `place`'s own, and no server or process is known. */
export function madeOwn(database: Database, place: Place): void {
	const all = <Row>(sql: string) => database.query<Row, []>(sql).all();
	const tables = new Set(
		all<{ name: string }>(
			"SELECT name FROM sqlite_master WHERE type = 'table'",
		).map(({ name }) => name),
	);
	const valuesOf = ([table, column]: (typeof ACTED_ON)[number]) =>
		tables.has(table)
			? all<{ value: string | null }>(
					`SELECT DISTINCT ${column} AS value FROM ${table}`,
				).flatMap(({ value }) => value || [])
			: [];
	const project = realpathSync.native(place.project);
	const records = realpathSync.native(recordsFolderOf(place));
	const root = realpathSync.native(place.root);

	database.run("UPDATE versions SET port = NULL, pid = NULL, log = NULL");
	database.run(
		"DELETE FROM meta WHERE key LIKE 'started:%' OR key LIKE 'hooked:%' OR key LIKE 'ready:%'",
	);
	for (const { key, value } of all<{ key: string; value: string }>(
		"SELECT key, value FROM meta WHERE key LIKE 'versions_in:%'",
	))
		database.run("UPDATE meta SET value = ? WHERE key = ?", [
			JSON.stringify({ ...JSON.parse(value), serving: {} }),
			key,
		]);
	for (const table of ["servers", "checkout_servers"])
		if (tables.has(table)) database.run(`DELETE FROM ${table}`);
	for (const table of ["graphs", "checkout_graphs"])
		if (tables.has(table)) database.run(`UPDATE ${table} SET state = 'gone'`);

	const recordsFolders = ACTED_ON.flatMap(valuesOf).flatMap((value) =>
		// as quoted once or more in JSON, its separators are many
		[...value.matchAll(A_RECORDS_FOLDER)].map(([folder]) => folder),
	);
	const isIn = (folder: string, holder: string) =>
		resolve(folder).toLowerCase().startsWith(resolve(holder).toLowerCase());
	const checkouts = FOLDERS.flatMap(valuesOf).filter(
		(folder) => !folder.match(A_RECORDS_FOLDER),
	);
	const moved = new Map<string, string>();
	for (const folder of recordsFolders) moved.set(folder, records);
	for (const folder of checkouts) {
		moved.set(folder, project);
		moved.set(asInJson(folder), project);
	}
	// the longest first: one may hold another
	const longestFirst = [...moved].sort(
		([one], [other]) => other.length - one.length,
	);
	for (const [table, column] of ACTED_ON)
		if (tables.has(table))
			for (const [was, is] of longestFirst)
				database.run(
					`UPDATE OR REPLACE ${table} SET ${column} = replace(${column}, ?, CASE WHEN json_valid(${column}) THEN ? ELSE ? END) WHERE instr(${column}, ?) > 0`,
					[was, asInJson(is), was.includes("\\\\") ? asInJson(is) : is, was],
				);

	// a copy that still names what it came from is not served: a command would write there
	const leftFolders = FOLDERS.flatMap(valuesOf).filter(
		(folder) => !isIn(folder, root),
	);
	const leftRecords = ACTED_ON.flatMap(valuesOf)
		.flatMap((value) => value.match(A_RECORDS_FOLDER) ?? [])
		.filter((folder) => !isIn(folder.replaceAll("\\\\", "\\"), records));
	const left = new Set([...leftFolders, ...leftRecords]);
	if (left.size)
		throw new Error(
			`the copy still names ${left.size} folders of the records given: not served`,
		);
}

/**
 * The dollars the bench of these records last went by stand at the prices of the copy's project, which may lack the prices
 * their own has: a start reads them back, as a real one does, instead of pricing every run again.
 */
function dollarsKept(database: Database, project: string): void {
	const isHeld = database
		.query("SELECT 1 FROM sqlite_master WHERE name = 'run_dollars'")
		.get();
	if (!isHeld) return;
	const prices = pricesMarkOf(
		CostReading.table({ records: { project: { folder: project } } }),
	);
	database.run(
		`UPDATE run_dollars SET prices = ? WHERE prices = (SELECT prices FROM run_dollars
		JOIN runs USING (run_id) ORDER BY runs.started_at DESC LIMIT 1)`,
		[prices],
	);
}

/** The place of the records at `given`, their file or its folder, copied; `project`, the repository they are of. */
export function givenPlace(
	given: string,
	project: string | undefined,
	scratch: string,
): Place {
	const from = statSync(given).isDirectory() ? given : dirname(given);
	if (!existsSync(join(from, RECORDS_FILE)))
		throw new Error(`no ${RECORDS_FILE} in ${from}`);
	const root = join(scratch, "bench");
	const place: Place = {
		root,
		home: join(root, "home"),
		project: join(root, "project"),
	};
	mkdirSync(place.home, { recursive: true });
	projectMade(place.project, project);
	// its own judging agents and servers are never started
	standInSettled(place.project, "given");
	const to = recordsFolderOf(place);
	mkdirSync(to, { recursive: true });
	const isKept = (name: string) =>
		!LEFT_OUT.has(name) &&
		// a copy an upgrade left is another set of records; the shared memory is the writer's own
		(!name.includes(".sqlite") ||
			name === RECORDS_FILE ||
			name === `${RECORDS_FILE}-wal`);
	for (const name of readdirSync(from).filter(isKept))
		cpSync(join(from, name), join(to, name), { recursive: true });
	const database = new Database(join(to, RECORDS_FILE));
	try {
		madeOwn(database, place);
		dollarsKept(database, place.project);
	} finally {
		database.close();
	}
	return place;
}
