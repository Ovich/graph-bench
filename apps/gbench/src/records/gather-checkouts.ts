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
import { RECORDS_BUSY_TIMEOUT_MS, SPENDING_CAP_KEY } from "./consts";
import { copyWhole } from "./copy-before-upgrade";
import { CHECKOUT_COPIES, checkoutCopiesOf } from "./kept-copies";
import { projectDisplayName } from "./project-name";
import { sayOnce } from "./said-once";
import { folderRecordedAt, holdsNothingAt, recordsHeldAt } from "./summary-at";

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

/** When its records were last written: the later of the database's own file and its log while the log holds writes
 * not yet in it (T92); a reader's open leaves both alone, or makes an empty log. */
const lastUsedOf = (benchHome: string, folder: string): number =>
	Math.max(
		...RECORDS_FILES.slice(0, 2)
			.map((file) => join(homeOf(benchHome, folder), file))
			.filter(existsSync)
			.map((file) => statSync(file))
			.filter((file) => file.size)
			.map((file) => file.mtimeMs),
	);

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

/** T92: a gather begun and not ended, in the kept records' meta (the key's once they moved): the next start ends it,
 * each dropped one's spend carried once. */
interface GatherJournal {
	kept: string;
	dropped: string[];
	carried: string[];
}
const GATHER_JOURNAL_KEY = "gather_journal";
/** What the intake keeps of the capture folder's files: how far each was read, the calls purged from it (T92). */
const CAPTURE_MARKS_WHERE =
	"key LIKE 'capture_offset:%' OR key LIKE 'capture_purged:%'";

/** The records a gather writes on: the spend carried with its journal entry, in one transaction. */
type GatheredRecords = {
	close(): void;
	meta: { set(key: string, value: string): void };
	transaction<T>(work: () => T): T;
};

/** The codes of a file another program holds open (Windows): the gather stops there, and goes on at the next start. */
const IN_USE = new Set(["EBUSY", "EPERM", "EACCES"]);

/** T119: a gather stopped by a file in use; its journal makes the next start go on from where it stopped (T92). */
export class GatherPaused extends Error {
	constructor(path: string) {
		super(
			`records gather paused (${path} is in use by another program); run the same line again once it's free`,
		);
	}
}

/** The gather, a file in use said as `GatherPaused`, never as a broken bench. */
export function gatherOrPaused<T>(gather: () => T): T {
	try {
		return gather();
	} catch (error) {
		const { code, path } = error as NodeJS.ErrnoException;
		if (code && IN_USE.has(code)) throw new GatherPaused(path ?? "a file");
		throw error;
	}
}

/**
 * Gathers into the key's records every earlier project of its repository and folder; undefined when there is none.
 * `carrySpend` counts on the kept records what a dropped one spent, both opened by `open`; `retireCaptureFolder` takes
 * the switch out of each one's own capture folder, left where it is (T15b); `dropVersionsFolder` removes a dropped one's
 * versions' worktrees and installs, never copied: git makes them again (T63). What it did is kept in the
 * key's home, said once by whoever reads next (`takeSaidOnce`), never only by the start that did it (T56). One that
 * failed partway is ended by the next start, from its journal (T92).
 */
export function gatherCheckouts<R extends GatheredRecords>(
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
	const homeAt = (folder: string) => homeOf(benchHome, folder);
	const databaseAt = (folder: string) => join(homeAt(folder), "records.sqlite");
	// T92: a cap or spend is held too
	const held = [key, ...earlierOf(key, benchHome)].filter(
		(folder) => typeof recordsHeldAt(homeAt(folder)) === "number",
	);
	const begun = held
		.map((folder) => journalAt(databaseAt(folder)))
		.find((journal) => journal);
	if (!begun && !held.some((folder) => folder !== key)) return undefined;
	const waitingOn = benchesOn(
		held.filter((folder) => folder !== key),
		benchHome,
	);
	if (waitingOn.length) return { waitingOn };
	const copies = checkoutCopiesOf(homeAt(key));
	const copyOf = (folder: string) =>
		join(copies, `${basename(folder)}-${folderHash(folder).slice(0, 8)}`);
	const journal = begun ?? beginGather(key, held, benchHome, copyOf);
	const { kept, dropped } = journal;
	// T109: the journal travels with the kept records, moved last: read from the key's, they are the key's now, and
	// every step before the move is done; the key is never dropped then, nor anything moved again
	const moved = kept !== key && journalAt(databaseAt(key))?.kept === kept;
	if (!moved) {
		// records the key took after a gather began and failed (a cap set meanwhile) carried too
		if (kept !== key && held.includes(key) && !dropped.includes(key))
			dropped.push(key);
		for (const folder of dropped) {
			// T92: carried in the step that moves it, once: the journal says so in the same transaction
			if (existsSync(databaseAt(folder)) && !journal.carried.includes(folder)) {
				const [into, from] = [open(kept), open(folder)];
				try {
					into.transaction(() => {
						carrySpend(from, into);
						journal.carried.push(folder);
						into.meta.set(GATHER_JOURNAL_KEY, JSON.stringify(journal));
					});
				} finally {
					from.close();
					into.close();
				}
			}
			if (existsSync(databaseAt(folder))) {
				dropVersionsFolder(join(homeAt(folder), "versions"));
				moveEntries(homeAt(folder), copyOf(folder));
			}
			// V4-12: its judges' folder set aside in its copy, as T109 sets the key's (the key's own is renamePaths')
			if (folder !== key) setJudgesAside(benchHome, folder, copyOf(folder));
			removeRecords(benchHome, folder, key);
		}
		if (kept !== key && existsSync(databaseAt(kept))) {
			// the key's own, copied whole when the gather began, makes room for the kept one
			removeRecords(benchHome, key, key);
			moveEntries(homeAt(kept), homeAt(key), copyOf(key));
		}
	}
	for (const folder of [kept, ...dropped])
		if (folder !== key) retireCaptureFolder(join(homeAt(folder), "capture"));
	if (kept !== key) {
		renamePaths(benchHome, kept, key, copyOf(key));
		removeRecords(benchHome, kept, key);
	}
	writeMeta(
		databaseAt(key),
		`DELETE FROM meta WHERE key = ?`,
		GATHER_JOURNAL_KEY,
	);
	sayOnce(
		homeAt(key),
		`records of ${dropped.length + 1} checkouts gathered into this project on ${localTimeText(now.toISOString())}: ${basename(kept)} kept${dropped.length ? `, ${dropped.map((folder) => basename(folder)).join(", ")} dropped (their spend since the budget was set counted on it)` : ""}; copies in ${copies}`,
	);
	return { kept, dropped, copies };
}

/**
 * T92: the first step of a gather: every home copied whole (the key's too, whatever it holds), then in one transaction
 * on the kept records the cap settled (theirs, else the first dropped one's), the key's capture marks taken in place of
 * theirs (the key's capture folder is the one read on), and the journal begun.
 */
function beginGather(
	key: string,
	held: string[],
	benchHome: string,
	copyOf: (folder: string) => string,
): GatherJournal {
	const databaseAt = (folder: string) =>
		join(homeOf(benchHome, folder), "records.sqlite");
	// read before the copies, which open them
	const [kept, ...dropped] = held.sort(
		(one, other) => lastUsedOf(benchHome, other) - lastUsedOf(benchHome, one),
	) as [string, ...string[]];
	mkdirSync(checkoutCopiesOf(homeOf(benchHome, key)), { recursive: true });
	for (const folder of new Set([kept, ...dropped, key]))
		if (existsSync(databaseAt(folder)))
			copyWhole(databaseAt(folder), `${copyOf(folder)}.sqlite`);
	const journal: GatherJournal = { kept, dropped, carried: [] };
	const cap = [kept, ...dropped]
		.flatMap((folder) =>
			metaAt(databaseAt(folder), "key = ?", SPENDING_CAP_KEY),
		)
		.at(0);
	const marks =
		kept !== key && existsSync(databaseAt(key))
			? metaAt(databaseAt(key), CAPTURE_MARKS_WHERE)
			: [];
	const database = new Database(databaseAt(kept));
	try {
		database.run(`PRAGMA busy_timeout = ${RECORDS_BUSY_TIMEOUT_MS}`);
		const set = ({ key: name, value }: MetaRow) =>
			database.run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", [
				name,
				value,
			]);
		database.transaction(() => {
			if (cap) set(cap);
			if (kept !== key) {
				database.run(`DELETE FROM meta WHERE ${CAPTURE_MARKS_WHERE}`);
				for (const mark of marks) set(mark);
			}
			set({ key: GATHER_JOURNAL_KEY, value: JSON.stringify(journal) });
		})();
	} finally {
		database.close();
	}
	return journal;
}

type MetaRow = { key: string; value: string };

/** The meta rows of the records at `path` that `where` picks, read-only; none where they cannot be read. */
function metaAt(path: string, where: string, ...args: string[]): MetaRow[] {
	if (!existsSync(path)) return [];
	let database: Database | undefined;
	try {
		database = new Database(path, { readonly: true, strict: true });
		return database
			.query<MetaRow, string[]>(`SELECT key, value FROM meta WHERE ${where}`)
			.all(...args);
	} catch {
		return [];
	} finally {
		database?.close();
	}
}

/** The gather a home's records began and did not end (T92). */
function journalAt(path: string): GatherJournal | undefined {
	const [row] = metaAt(path, "key = ?", GATHER_JOURNAL_KEY);
	return row && (JSON.parse(row.value) as GatherJournal);
}

/** One write on the records at `path`, where they are. */
function writeMeta(path: string, sql: string, ...args: string[]): void {
	if (!existsSync(path)) return;
	const database = new Database(path);
	try {
		database.run(`PRAGMA busy_timeout = ${RECORDS_BUSY_TIMEOUT_MS}`);
		database.run(sql, args);
	} finally {
		database.close();
	}
}

/**
 * T68b: a new project of a repository whose servers all shared its root `sharedRoot`'s home before (T68), told once by
 * its first reader, CLI or page, where those records are and the index's link to them, when this home's index runs
 * (T121: never another home's); the root's home kept as it is.
 */
export function tellSharedRootHome(
	key: string,
	benchHome: string,
	sharedRoot: string,
	hubUrl: string | undefined,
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
		`earlier records of this repository are in ${shared}${hubUrl ? `: open ${openUrlAt(hubUrl, folderHash(sharedRoot))}` : ""}`,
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
				? {
						name: `${projectDisplayName(folder, record?.repository)} (${folder})`,
						isNamed: true,
					}
				: { name, isNamed: false },
		];
	});
	if (removed.length) {
		mkdirSync(homeOf(benchHome, key), { recursive: true });
		sayOnce(homeOf(benchHome, key), emptyHomesRemovedWords(removed));
	}
	return removed.map(({ name }) => name);
}

/** D4-10: the homes removed by their projects' names, those no record names counted, never by their internal hash. */
function emptyHomesRemovedWords(
	removed: readonly { name: string; isNamed: boolean }[],
): string {
	const named = removed
		.filter(({ isNamed }) => isNamed)
		.map(({ name }) => name);
	const unnamed = removed.length - named.length;
	const which = [
		...(named.length ? [named.join(", ")] : []),
		...(unnamed ? [`${unnamed} whose folder no record names`] : []),
	].join(" and ");
	return `removed ${removed.length} empty project home${removed.length === 1 ? "" : "s"} at the bench's start (no run, experiment, lab, spend or capture): ${which}`;
}

/**
 * Everything of a project's home but its capture folder and the copies, into `to`, the database last (T92: a home moved
 * partway stays held, so the next start moves the rest). A folder `to` has already is set aside in `aside` first: Bun's
 * rename on Windows throws over a folder (EPERM), where it replaces a file.
 */
function moveEntries(from: string, to: string, aside?: string): void {
	mkdirSync(to, { recursive: true });
	const last = (name: string) => RECORDS_FILES.toReversed().indexOf(name);
	for (const name of readdirSync(from)
		.filter((name) => !NEVER_MOVED.includes(name))
		.sort((one, other) => last(one) - last(other))) {
		const target = join(to, name);
		if (aside && existsSync(target) && statSync(target).isDirectory()) {
			mkdirSync(aside, { recursive: true });
			renameSync(target, join(aside, name));
		}
		renameSync(join(from, name), target);
	}
}

/** A checkout's judges' folder (`judges/<its hash>`), when it has one, moved into `aside` under a free name (T109). */
function setJudgesAside(
	benchHome: string,
	folder: string,
	aside: string,
): void {
	const judges = join(benchHome, "judges", folderHash(folder));
	if (!existsSync(judges)) return;
	mkdirSync(aside, { recursive: true });
	renameSync(judges, freeNameIn(aside, "judges"));
}

/** `name` in `folder`, else `name-2`, `name-3`…: the first nothing holds. */
function freeNameIn(folder: string, name: string): string {
	for (let suffix = 1; ; suffix++) {
		const path = join(folder, suffix === 1 ? name : `${name}-${suffix}`);
		if (!existsSync(path)) return path;
	}
}

/** The database left by a dropped project, and the instance record of one that is no project any more. */
function removeRecords(benchHome: string, folder: string, key: string): void {
	for (const file of RECORDS_FILES)
		rmSync(join(homeOf(benchHome, folder), file), { force: true });
	if (folder !== key)
		rmSync(instanceFileOf(benchHome, folder), { force: true });
}

/**
 * The columns the bench writes a path of its home in (T114, L4), as written or inside JSON: only these are renamed by a
 * gather. A captured value naming the same path is the app's, kept as it was. Every column whose name says it holds a
 * path is here or in `NEVER_HOME_PATHS` (gather-checkouts.test.ts holds the schema to it).
 */
export const HOME_PATH_COLUMNS: Readonly<Record<string, readonly string[]>> = {
	runs: ["worktree"],
	labs: ["folder"],
	versions: ["worktree", "log"],
	experiments: ["setup"],
	experiment_setups: ["path", "setup"],
	comparisons: ["setup"],
	// a version server's keys by its folder, the folder a checkout last tried a version from
	meta: ["key", "value"],
};

/** Columns named for a path that is never one of the home: a namespace, an HTTP path, an answer's source, an entry. */
export const NEVER_HOME_PATHS: Readonly<Record<string, readonly string[]>> = {
	calls: ["path"],
	reads: ["paths"],
	captured_calls: ["path"],
	outside_reads: ["path"],
	judgements: ["from_file"],
	entries: ["root", "root_seq"],
	root_marks: ["root"],
};

/**
 * The paths the moved records hold under their old home (versions' worktrees, labs, judges' folders) named under the
 * key's, in `HOME_PATH_COLUMNS`; the versions' git worktrees told where they are now. A judges' folder the key had
 * is set aside in `aside` first, as `moveEntries` does (T109: Bun's rename throws over a folder on Windows).
 */
function renamePaths(
	benchHome: string,
	kept: string,
	key: string,
	aside: string,
): void {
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
	if (existsSync(judges[0])) {
		setJudgesAside(benchHome, key, aside);
		renameSync(judges[0], judges[1]);
	}
	const database = new Database(join(homeOf(benchHome, key), "records.sqlite"));
	try {
		database.transaction(() => {
			for (const [name, named] of Object.entries(HOME_PATH_COLUMNS))
				for (const { name: column } of database
					.query<{ name: string }, []>(`PRAGMA table_info("${name}")`)
					.all()
					.filter((each) => named.includes(each.name)))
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
