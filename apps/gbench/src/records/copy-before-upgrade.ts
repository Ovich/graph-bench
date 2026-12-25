// An upgrade that drops or clears rows keeps them first: the whole database as it was, WAL included, in a copy beside
// it, read back whole before it counts as one. Read-only on the records, so a copy that cannot be made leaves them byte
// for byte as they were.
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import {
	closeSync,
	existsSync,
	fsyncSync,
	openSync,
	readdirSync,
	readSync,
	renameSync,
	rmSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { RECORDS_BUSY_TIMEOUT_MS } from "./consts";

/** The records kept as they were before an upgrade. */
export interface UpgradeCopy {
	fromSchema: number;
	path: string;
	/** How many rows of each table the upgrade drops or clears, of those that had any: the copy holds as many. */
	lost: Record<string, number>;
}

/** The records are left in their older schema: no copy of what the upgrade would drop could be made. */
export class RecordsNotCopied extends Error {
	static at(path: string, why: string): RecordsNotCopied {
		return new RecordsNotCopied(
			`records not opened, nothing changed: what their upgrade would drop could not be copied first (${why}): ${path}`,
		);
	}
}

const COPY_NAME = /^records-schema\d+(-\d+)?\.sqlite$/;

/** Every copy an upgrade left in a project's records folder. */
export const upgradeCopiesIn = (recordsFolder: string): string[] =>
	readdirSync(recordsFolder)
		.filter((name) => COPY_NAME.test(name))
		.map((name) => join(recordsFolder, name));

/**
 * Copies the records at `path` when their upgrade would lose rows: `lostFrom` names the tables it drops or clears from
 * a schema. Undefined when it loses none. The copy already made of this very state is taken again, after a crash
 * between the two; any other existing copy is kept, the new one named beside it.
 */
export function copyBeforeUpgrade(
	path: string,
	lostFrom: (schema: number) => readonly string[],
): UpgradeCopy | undefined {
	if (!existsSync(path)) return undefined;
	let partial: string | undefined;
	let records: Database | undefined;
	try {
		records = new Database(path, { readonly: true, strict: true });
		records.run(`PRAGMA busy_timeout = ${RECORDS_BUSY_TIMEOUT_MS}`);
		const fromSchema = schemaOf(records);
		if (fromSchema === undefined) return undefined;
		const lost = rowsIn(records, lostFrom(fromSchema));
		if (!Object.keys(lost).length) return undefined;
		// P-2: the bytes hashed only for an upgrade that loses rows, never at every open (hundreds of MB)
		const state = stateOf(path);
		for (let n = 1; ; n++) {
			const copy = join(
				dirname(path),
				`records-schema${fromSchema}${n === 1 ? "" : `-${n}`}.sqlite`,
			);
			if (existsSync(copy)) {
				if (stateCopiedIn(copy) === state && !faultOf(copy, lost))
					return { fromSchema, path: copy, lost };
				continue;
			}
			partial = `${copy}.partial`;
			rmSync(partial, { force: true });
			records.run("VACUUM INTO ?", [partial]);
			markCopyOf(partial, state);
			const fault = faultOf(partial, lost);
			if (fault) throw new Error(`the copy is not whole: ${fault}`);
			renameSync(partial, copy);
			return { fromSchema, path: copy, lost };
		}
	} catch (error) {
		discard(partial);
		throw RecordsNotCopied.at(
			path,
			error instanceof Error ? error.message : String(error),
		);
	} finally {
		records?.close();
	}
}

/** A whole copy of the records at `path` in `copy`, read back with every table's rows before it counts as one (T15b). */
export function copyWhole(path: string, copy: string): void {
	const records = new Database(path, { readonly: true, strict: true });
	try {
		records.run(`PRAGMA busy_timeout = ${RECORDS_BUSY_TIMEOUT_MS}`);
		const tables = records
			.query<{ name: string }, []>(
				"SELECT name FROM sqlite_master WHERE type = 'table'",
			)
			.all();
		const rows = rowsIn(
			records,
			tables.map(({ name }) => name),
		);
		rmSync(copy, { force: true });
		records.run("VACUUM INTO ?", [copy]);
		const fault = faultOf(copy, rows);
		if (fault) {
			discard(copy);
			throw new Error(`the copy of ${path} is not whole: ${fault}`);
		}
	} finally {
		records.close();
	}
}

/** What a failed copy left, so a full disk gets its space back. */
function discard(partial: string | undefined): void {
	try {
		if (partial) rmSync(partial, { force: true });
	} catch {
		// the next copy removes it first
	}
}

function schemaOf(records: Database): number | undefined {
	return hasTable(records, "schema_version")
		? records
				.query<{ version: number }, []>("SELECT version FROM schema_version")
				.get()?.version
		: undefined;
}

const hasTable = (records: Database, table: string): boolean =>
	records
		.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
		.get(table) !== null;

/** How many rows each of these tables has, those with none left out. */
const rowsIn = (
	records: Database,
	tables: readonly string[],
): Record<string, number> =>
	Object.fromEntries(
		[...new Set(tables)].flatMap((table) => {
			if (!hasTable(records, table)) return [];
			const { n } = records
				.query<{ n: number }, []>(`SELECT COUNT(*) AS n FROM ${table}`)
				.get() ?? { n: 0 };
			return n ? [[table, n]] : [];
		}),
	);

/** What is wrong with a copy read back from the disk: damaged, or without every row the upgrade is about to lose. */
function faultOf(
	copy: string,
	lost: Readonly<Record<string, number>>,
): string | undefined {
	let held: Database | undefined;
	try {
		held = new Database(copy, { readonly: true });
		const said = held
			.query<{ quick_check: string }, []>("PRAGMA quick_check(1)")
			.get()?.quick_check;
		if (said !== "ok") return said ?? "it cannot be checked";
		const copied = rowsIn(held, Object.keys(lost));
		const short = Object.keys(lost).find((each) => copied[each] !== lost[each]);
		return (
			short &&
			`${copied[short] ?? 0} of the ${lost[short]} rows of ${short} are in it`
		);
	} catch (error) {
		return error instanceof Error ? error.message : String(error);
	} finally {
		held?.close();
	}
}

/**
 * Which state of the records a copy holds: their files' bytes hashed, in the 32 bits SQLite keeps for its user. Never
 * their times: a write can leave a file's size and time as they were.
 */
function stateOf(path: string): number {
	const hash = createHash("sha256");
	const chunk = Buffer.alloc(HASHED_AT_ONCE);
	for (const file of [path, `${path}-wal`]) {
		if (!existsSync(file)) continue;
		const open = openSync(file, "r");
		try {
			for (let read = 1; read > 0; ) {
				read = readSync(open, chunk);
				hash.update(chunk.subarray(0, read));
			}
		} finally {
			closeSync(open);
		}
	}
	return hash.digest().readInt32BE();
}
const HASHED_AT_ONCE = 4 * 1024 * 1024;

/** Undefined for a file of that name that is no database: kept too. */
function stateCopiedIn(copy: string): number | undefined {
	let held: Database | undefined;
	try {
		held = new Database(copy, { readonly: true });
		return held.query<{ user_version: number }, []>("PRAGMA user_version").get()
			?.user_version;
	} catch {
		return undefined;
	} finally {
		held?.close();
	}
}

/** Marked and on the disk before it takes its name: a copy under its name is whole. */
function markCopyOf(partial: string, state: number): void {
	const copy = new Database(partial);
	copy.run(`PRAGMA user_version = ${state}`);
	copy.close();
	const file = openSync(partial, "r+");
	fsyncSync(file);
	closeSync(file);
}
