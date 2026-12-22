// One project a repository and folder (T15b): the records earlier builds kept under a checkout's or a subfolder's own
// name gathered into the project's, once, at the first start under it. Every one copied whole first; one with records
// moves; of several, the latest used is kept whole and the others dropped, what they spent counted on the kept one.
import { Database } from "bun:sqlite";
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	statSync,
} from "node:fs";
import { basename, join, relative } from "node:path";
import { openUrlAt } from "../lib/bench-home";
import { folderHash } from "../lib/folder-hash";
import { git } from "../lib/git";
import { localTimeText } from "../lib/local-time";
import { processIsAlive } from "../lib/process-alive";
import { checkoutOf } from "../lib/repository";
import { RECORDS_SCHEMA_VERSION } from "./consts";
import { copyWhole } from "./copy-before-upgrade";
import { CHECKOUT_COPIES, checkoutCopiesOf } from "./kept-copies";
import { projectDisplayName } from "./project-name";
import { sayOnce } from "./said-once";
import { folderRecordedAt, heldAt, holdsNothingAt } from "./summary-at";

/** What a start gathered, or the benches of an earlier build it waits on: said in one line. */
export type GatheredCheckouts =
	| {
			/** The project whose records were kept whole, now the key's. */
			kept: string;
			/** Those dropped, their copies kept. */
			dropped: string[];
			/** Where the copies of every one gathered are, read back whole before anything moved. */
			copies: string;
	  }
	/** Nothing moved: a bench of an earlier build still runs on these records, gathered at the first start once it ends. */
	| { waitingOn: { folder: string; pid: number }[] };

const RECORDS_FILES = [
	"records.sqlite",
	"records.sqlite-wal",
	"records.sqlite-shm",
];
/** Left where they are: a checkout's capture folder; the copies made here. */
const NEVER_MOVED = ["capture", CHECKOUT_COPIES];

const homeOf = (benchHome: string, folder: string) =>
	join(benchHome, "projects", folderHash(folder));
const instanceFileOf = (benchHome: string, folder: string) =>
	join(benchHome, "instances", `${folderHash(folder)}.json`);

/** The projects earlier builds started in this key's checkouts, at the same folder or below it, holding records. */
function earlierOf(key: string, benchHome: string): string[] {
	const own = checkoutOf(key);
	if (!own) return [];
	const inRepository = relative(own.root, key);
	const instances = join(benchHome, "instances");
	const started = existsSync(instances) ? readdirSync(instances) : [];
	return started.flatMap((name) => {
		const folder = name.endsWith(".json")
			? instanceRecordOf(join(instances, name))?.folder
			: undefined;
		const checkout = folder && folder !== key ? checkoutOf(folder) : undefined;
		if (!folder || checkout?.common !== own.common) return [];
		const below = relative(inRepository, relative(checkout.root, folder));
		return below.startsWith("..") ? [] : [folder];
	});
}

/** An instance record as an earlier build wrote it; none where it does not parse. */
function instanceRecordOf(
	file: string,
): { folder?: string; repository?: string; pid?: number | null } | undefined {
	try {
		return JSON.parse(readFileSync(file, "utf8"));
	} catch {
		return undefined;
	}
}

/** When its records were last written: the database's own file, which its last close wrote everything into; a reader's
 * open touches only the files beside it. */
const lastUsedOf = (benchHome: string, folder: string): number =>
	statSync(join(homeOf(benchHome, folder), "records.sqlite")).mtimeMs;

/** The benches an earlier build still runs on records this key gathers: the instance replaces them first (T15b). */
export const earlierBenchesOf = (key: string, benchHome: string) =>
	benchesOn(earlierOf(key, benchHome), benchHome);

/** The benches of an earlier build still running on these folders' records, by pid. */
const benchesOn = (folders: string[], benchHome: string) =>
	folders.flatMap((folder) => {
		const pid = servingPidOf(benchHome, folder);
		return pid === undefined ? [] : [{ folder, pid }];
	});

/** The pid of a bench of an earlier build still running on its records; none when it ended. */
function servingPidOf(benchHome: string, folder: string): number | undefined {
	const pid = instanceRecordOf(instanceFileOf(benchHome, folder))?.pid;
	return pid != null && processIsAlive(pid) ? pid : undefined;
}

/**
 * Gathers into the key's records every earlier project of its repository and folder; undefined when there is none.
 * `carrySpend` counts on the kept records what a dropped one spent, both opened by `open`; `retireCaptureFolder` takes
 * the switch out of each one's own capture folder, left where it is (T15b); `dropVersionsFolder` removes a dropped one's
 * versions' worktrees and installs, never copied: git makes them again (T63). What it did is kept in the
 * key's home, said once by whoever reads next (`takeSaidOnce`), never only by the start that did it (T56).
 */
export function gatherCheckouts<R extends { close(): void }>(
	key: string,
	benchHome: string,
	open: (folder: string) => R,
	{
		carrySpend,
		retireCaptureFolder,
		dropVersionsFolder,
	}: {
		carrySpend: (from: R, into: R) => void;
		retireCaptureFolder: (folder: string) => void;
		dropVersionsFolder: (folder: string) => number;
	},
	now: Date,
): GatheredCheckouts | undefined {
	const held = [key, ...earlierOf(key, benchHome)].filter((folder) => {
		const records = heldAt(homeOf(benchHome, folder));
		return records && records.schema <= RECORDS_SCHEMA_VERSION;
	});
	if (held.length === 0 || (held.length === 1 && held[0] === key))
		return undefined;
	const waitingOn = benchesOn(
		held.filter((folder) => folder !== key),
		benchHome,
	);
	if (waitingOn.length) return { waitingOn };
	// read before the copies, which open them
	const [kept, ...dropped] = held.sort(
		(one, other) => lastUsedOf(benchHome, other) - lastUsedOf(benchHome, one),
	) as [string, ...string[]];
	const copies = checkoutCopiesOf(homeOf(benchHome, key));
	mkdirSync(copies, { recursive: true });
	const copyOf = (folder: string) =>
		join(copies, `${basename(folder)}-${folderHash(folder).slice(0, 8)}`);
	for (const folder of [kept, ...dropped])
		copyWhole(
			join(homeOf(benchHome, folder), "records.sqlite"),
			`${copyOf(folder)}.sqlite`,
		);
	if (dropped.length) {
		const into = open(kept);
		for (const folder of dropped) {
			const from = open(folder);
			carrySpend(from, into);
			from.close();
		}
		into.close();
	}
	for (const folder of dropped) {
		dropVersionsFolder(join(homeOf(benchHome, folder), "versions"));
		moveEntries(homeOf(benchHome, folder), copyOf(folder));
		removeRecords(benchHome, folder, key);
	}
	for (const folder of [kept, ...dropped])
		if (folder !== key)
			retireCaptureFolder(join(homeOf(benchHome, folder), "capture"));
	if (kept !== key) {
		moveEntries(homeOf(benchHome, kept), homeOf(benchHome, key));
		renamePaths(benchHome, kept, key);
		removeRecords(benchHome, kept, key);
	}
	sayOnce(
		homeOf(benchHome, key),
		`records of ${dropped.length + 1} checkouts gathered into this project on ${localTimeText(now.toISOString())}: ${basename(kept)} kept${dropped.length ? `, ${dropped.map((folder) => basename(folder)).join(", ")} dropped (their spend counted on it)` : ""}; copies in ${copies}`,
	);
	return { kept, dropped, copies };
}

/**
 * T68b: a new project of a repository whose servers all shared its root `sharedRoot`'s home before (T68), told once by
 * its first reader, CLI or page, where those records are and the index's link to them; the root's home kept as it is.
 */
export function tellSharedRootHome(
	key: string,
	benchHome: string,
	sharedRoot: string,
	hubUrl: string,
): void {
	const [home, shared] = [
		homeOf(benchHome, key),
		homeOf(benchHome, sharedRoot),
	];
	if (
		relative(sharedRoot, key) === "" ||
		existsSync(join(home, "records.sqlite")) ||
		!existsSync(join(shared, "records.sqlite"))
	)
		return;
	mkdirSync(home, { recursive: true });
	sayOnce(
		home,
		`earlier records of this repository are in ${shared}: open ${openUrlAt(hubUrl, folderHash(sharedRoot))}`,
	);
}

/**
 * T63: every other project home holding nothing (`holdsNothingAt`), or instance record with no home, with no bench running
 * on it, removed with its instance record, its versions' worktrees by `dropVersionsFolder`; said once in the key's home. The names of those removed.
 */
export function dropEmptyHomes(
	key: string,
	benchHome: string,
	dropVersionsFolder: (folder: string) => number,
): string[] {
	const [projects, instances] = ["projects", "instances"].map((each) =>
		join(benchHome, each),
	) as [string, string];
	const listed = (folder: string) =>
		existsSync(folder) ? readdirSync(folder) : [];
	const keys = new Set([
		...listed(projects),
		...listed(instances)
			.filter((name) => name.endsWith(".json"))
			.map((name) => name.slice(0, -".json".length)),
	]);
	const own = folderHash(key);
	const removed = [...keys].flatMap((name) => {
		const home = join(projects, name);
		const instanceFile = join(instances, `${name}.json`);
		const record = instanceRecordOf(instanceFile);
		if (
			name === own ||
			name.endsWith(".deleting") ||
			(existsSync(home) && !statSync(home).isDirectory()) ||
			(record?.pid != null && processIsAlive(record.pid)) ||
			!holdsNothingAt(home)
		)
			return [];
		// named by its folder, from its records where no instance record says it (T66); read before it goes
		const folder = record?.folder ?? folderRecordedAt(home);
		dropVersionsFolder(join(home, "versions"));
		rmSync(home, { recursive: true, force: true });
		rmSync(instanceFile, { force: true });
		return [
			folder
				? `${projectDisplayName(folder, record?.repository)} (${folder})`
				: name,
		];
	});
	if (removed.length) {
		mkdirSync(homeOf(benchHome, key), { recursive: true });
		sayOnce(
			homeOf(benchHome, key),
			`removed ${removed.length} empty project home${removed.length === 1 ? "" : "s"} at the bench's start (no run, experiment, lab, spend or capture): ${removed.join(", ")}`,
		);
	}
	return removed;
}

/** Everything of a project's home but its capture folder and the copies, into `to`; the database files too. */
function moveEntries(from: string, to: string): void {
	mkdirSync(to, { recursive: true });
	for (const name of readdirSync(from))
		if (!NEVER_MOVED.includes(name))
			renameSync(join(from, name), join(to, name));
}

/** The database left by a dropped project, and the instance record of one that is no project any more. */
function removeRecords(benchHome: string, folder: string, key: string): void {
	for (const file of RECORDS_FILES)
		rmSync(join(homeOf(benchHome, folder), file), { force: true });
	if (folder !== key)
		rmSync(instanceFileOf(benchHome, folder), { force: true });
}

/**
 * The paths the moved records hold under their old home (versions' worktrees, labs, judges' folders) named under the
 * key's, as written and inside JSON; the versions' git worktrees told where they are now.
 */
function renamePaths(benchHome: string, kept: string, key: string): void {
	const pairs = ["projects", "judges"].flatMap((where): [string, string][] => {
		const [from, to] = [kept, key].map((each) =>
			join(benchHome, where, folderHash(each)),
		) as [string, string];
		return [
			[from, to],
			[JSON.stringify(from).slice(1, -1), JSON.stringify(to).slice(1, -1)],
		];
	});
	const judges = pairs[2] as [string, string];
	if (existsSync(judges[0])) renameSync(judges[0], judges[1]);
	const database = new Database(join(homeOf(benchHome, key), "records.sqlite"));
	try {
		const tables = database
			.query<{ name: string }, []>(
				"SELECT name FROM sqlite_master WHERE type = 'table'",
			)
			.all();
		database.transaction(() => {
			for (const { name } of tables)
				for (const { name: column } of database
					.query<{ name: string }, []>(`PRAGMA table_info("${name}")`)
					.all())
					for (const [from, to] of pairs)
						database.run(
							`UPDATE "${name}" SET "${column}" = REPLACE("${column}", ?1, ?2) WHERE typeof("${column}") = 'text' AND instr("${column}", ?1)`,
							[from, to],
						);
		})();
	} finally {
		database.close();
	}
	const versions = join(homeOf(benchHome, key), "versions");
	for (const name of existsSync(versions) ? readdirSync(versions) : [])
		git(join(versions, name), "worktree", "repair");
}
