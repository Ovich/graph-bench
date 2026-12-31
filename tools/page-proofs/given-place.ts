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
import { git } from "../../apps/gbench/src/lib/git-fixture";
import { type Place, recordsFolderOf } from "./bench";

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

/** Every folder the records name as a checkout of their project becomes `project`, and no server or process is known. */
function madeOwn(database: Database, project: string): void {
	const all = <Row>(sql: string) => database.query<Row, []>(sql).all();
	const tables = new Set(
		all<{ name: string }>(
			"SELECT name FROM sqlite_master WHERE type = 'table'",
		).map(({ name }) => name),
	);
	const checkouts = [
		"SELECT worktree AS folder FROM runs",
		"SELECT checkout AS folder FROM recordings",
		...(tables.has("checkout_graphs")
			? ["SELECT checkout AS folder FROM checkout_graphs"]
			: []),
	].join(" UNION ");
	const folders = all<{ folder: string | null }>(checkouts)
		.flatMap(({ folder }) => folder || [])
		// the longest first: one may hold another
		.sort((one, other) => other.length - one.length);
	const texts = [
		["runs", "worktree"],
		["recordings", "checkout"],
		["checkout_graphs", "checkout"],
		["versions", "worktree"],
		["experiments", "setup"],
		["meta", "value"],
	].filter(([table]) => tables.has(table as string));
	const inJson = (folder: string) => JSON.stringify(folder).slice(1, -1);
	for (const folder of folders)
		for (const [table, column] of texts)
			for (const [was, is] of [
				[inJson(folder), inJson(project)],
				[folder, project],
			] as const)
				database.run(
					`UPDATE OR IGNORE ${table} SET ${column} = replace(${column}, ?, ?)`,
					[was, is],
				);
	database.run("UPDATE versions SET port = NULL, pid = NULL, log = NULL");
	database.run("DELETE FROM meta WHERE key LIKE 'started:%'");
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
		madeOwn(database, realpathSync.native(place.project));
	} finally {
		database.close();
	}
	return place;
}
