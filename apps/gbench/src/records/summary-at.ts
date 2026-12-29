// A home's records summed up for the index (index slice #1242): read-only, three small queries, no project, no folder
// and no git, so a home whose folder is gone is summed up as well.
import { Database } from "bun:sqlite";
import { existsSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { type RunStatus, shownStatusOf } from "@graph-bench/contracts";
import { folderHash } from "../lib/folder-hash";
import { keyFileOf } from "../lib/send-key";
import { hasCheckoutTables } from "./checkout-records";
import {
	RECORDS_SCHEMA_VERSION,
	SPENDING_CAP_KEY,
	SPENT_ON_DROPPED_KEY,
	SPENT_UNKEPT_KEY,
} from "./consts";
import { copyFoldersIn } from "./kept-copies";

export type HomeSummary =
	| {
			runs: number;
			/** `status` is `interrupted` when the run's thread waits, else the run's own. */
			lastRun?: {
				graph: string;
				run: string;
				startedAt: string;
				status: RunStatus;
			};
			/** Any run whose status is `running`; the caller ANDs it with a live bench. */
			graphRunning: boolean;
			/** A graph an Agent Server serves (by langgraph.json or a URL attached), not an app's captured one. */
			served?: boolean;
	  }
	| { newer: true };

/** What a person would lose with a home; a server attached or a version pinned is made again. */
const HELD_TABLES = ["runs", "labs", "cases", "samples", "experiments"];

/** A home's records when it holds any: their runs and schema; read-only, nothing upgraded. */
export function heldAt(
	homeDir: string,
): { runs: number; schema: number } | undefined {
	const path = join(homeDir, "records.sqlite");
	if (!existsSync(path)) return undefined;
	let database: Database | undefined;
	try {
		database = new Database(path, { readonly: true, strict: true });
		const rowsOf = (table: string): number => {
			try {
				return (
					database
						?.query<{ count: number }, []>(
							`SELECT COUNT(*) AS count FROM ${table}`,
						)
						.get()?.count ?? 0
				);
			} catch {
				// a schema without this table
				return 0;
			}
		};
		const schema = database
			.query<{ version: number }, []>("SELECT version FROM schema_version")
			.get()?.version;
		return schema !== undefined && HELD_TABLES.some((table) => rowsOf(table))
			? { runs: rowsOf("runs"), schema }
			: undefined;
	} catch {
		return undefined;
	} finally {
		database?.close();
	}
}

/**
 * T63: a home a person loses nothing with: no run, experiment, lab, case or sample, no spend nor cap, no captured call
 * nor capture file, no copy kept (T92: a gather's or an upgrade's). Records it cannot read, or of a newer gbench, hold something.
 */
export function holdsNothingAt(homeDir: string): boolean {
	const capture = join(homeDir, "capture");
	if (
		// the person wrote their key there
		existsSync(keyFileOf(homeDir)) ||
		(existsSync(capture) &&
			readdirSync(capture, { recursive: true }).some((name) =>
				String(name).endsWith(".jsonl"),
			)) ||
		copyFoldersIn(homeDir).length
	)
		return false;
	return (
		!existsSync(join(homeDir, "records.sqlite")) ||
		recordsHeldAt(homeDir) === "nothing"
	);
}

/**
 * What a home's records hold a person would lose (T63, T92: a cap or spend counts): their schema when anything, "nothing"
 * when they hold nothing, "unread" when they cannot be read or are of a newer gbench.
 */
export function recordsHeldAt(homeDir: string): number | "nothing" | "unread" {
	let database: Database | undefined;
	try {
		database = new Database(join(homeDir, "records.sqlite"), {
			readonly: true,
			strict: true,
		});
		const schema = database
			.query<{ version: number }, []>("SELECT version FROM schema_version")
			.get()?.version;
		if (schema === undefined || schema > RECORDS_SCHEMA_VERSION)
			return "unread";
		const tables = new Set(
			database
				.query<{ name: string }, []>(
					"SELECT name FROM sqlite_master WHERE type = 'table'",
				)
				.all()
				.map(({ name }) => name),
		);
		const holds = (sql: string, ...args: string[]) =>
			database?.query<{ held: number }, string[]>(sql).get(...args)?.held === 1;
		return [...HELD_TABLES, "captured_calls"].some(
			(table) =>
				tables.has(table) &&
				holds(`SELECT EXISTS (SELECT 1 FROM ${table}) AS held`),
		) ||
			(tables.has("meta") &&
				holds(
					"SELECT EXISTS (SELECT 1 FROM meta WHERE key IN (?1, ?2, ?3)) AS held",
					SPENDING_CAP_KEY,
					SPENT_ON_DROPPED_KEY,
					SPENT_UNKEPT_KEY,
				))
			? schema
			: "nothing";
	} catch {
		return "unread";
	} finally {
		database?.close();
	}
}

/**
 * T66: the folder a home is the records of, as its checkouts' rows name it (the one whose hash is the home's name), for
 * a home with no instance record; undefined where none does or the records cannot be read.
 */
export function folderRecordedAt(homeDir: string): string | undefined {
	const path = join(homeDir, "records.sqlite");
	if (!existsSync(path)) return undefined;
	let database: Database | undefined;
	try {
		database = new Database(path, { readonly: true, strict: true });
		if (!hasCheckoutTables(database)) return undefined;
		return database
			.query<{ checkout: string }, []>(
				"SELECT checkout FROM checkout_servers UNION SELECT checkout FROM checkout_graphs",
			)
			.all()
			.map(({ checkout }) => checkout)
			.find((checkout) => folderHash(checkout) === basename(homeDir));
	} catch {
		return undefined;
	} finally {
		database?.close();
	}
}

/** T63: what a home's records say of the bench's worktrees, for `projects`. */
interface WorktreeUses {
	/** When each folder a version was served from was last used, by its path (`used:<path>`), ms. */
	usedAt: Map<string, number>;
	/** An unfinished experiment names a version the bench serves from its own worktree (not the original). */
	isReplayedNeeded: boolean;
}

/** T63: read-only; nothing said where the records cannot be read. */
export function worktreeUsesAt(homeDir: string): WorktreeUses {
	const uses: WorktreeUses = { usedAt: new Map(), isReplayedNeeded: false };
	const path = join(homeDir, "records.sqlite");
	if (!existsSync(path)) return uses;
	let database: Database | undefined;
	try {
		database = new Database(path, { readonly: true, strict: true });
		for (const { key, value } of database
			.query<{ key: string; value: string }, []>(
				"SELECT key, value FROM meta WHERE key LIKE 'used:%'",
			)
			.all()) {
			const at = Date.parse(value);
			if (!Number.isNaN(at)) uses.usedAt.set(key.slice("used:".length), at);
		}
		const replayed = new Set(
			database
				.query<{ name: string }, []>(
					"SELECT name FROM versions WHERE original = 0",
				)
				.all()
				.map(({ name }) => name),
		);
		uses.isReplayedNeeded = database
			.query<{ setup: string }, []>(
				"SELECT setup FROM experiments WHERE state <> 'ended'",
			)
			.all()
			.some(({ setup }) =>
				((JSON.parse(setup) as { versions?: string[] }).versions ?? []).some(
					(name) => replayed.has(name),
				),
			);
	} catch {
		// records of another schema, or none yet: nothing said
	} finally {
		database?.close();
	}
	return uses;
}

const EMPTY: HomeSummary = { runs: 0, graphRunning: false };

export function summaryAt(homeDir: string): HomeSummary {
	const path = join(homeDir, "records.sqlite");
	if (!existsSync(path)) return EMPTY;
	let database: Database;
	try {
		database = new Database(path, { readonly: true, strict: true });
	} catch {
		return EMPTY;
	}
	try {
		const version = database
			.query<{ version: number }, []>("SELECT version FROM schema_version")
			.get()?.version;
		if (version !== undefined && version > RECORDS_SCHEMA_VERSION)
			return { newer: true };
		const runs =
			database
				.query<{ count: number }, []>("SELECT COUNT(*) AS count FROM runs")
				.get()?.count ?? 0;
		const last = database
			.query<
				{
					graph_id: string;
					name: string;
					started_at: string;
					status: RunStatus;
					thread_status: string | null;
					interrupt: string | null;
				},
				[]
			>(
				"SELECT graph_id, name, started_at, status, thread_status, interrupt FROM runs ORDER BY started_at DESC LIMIT 1",
			)
			.get();
		const running =
			database
				.query<{ running: number }, []>(
					"SELECT EXISTS (SELECT 1 FROM runs WHERE status = 'running') AS running",
				)
				.get()?.running === 1;
		const served =
			database
				.query<{ served: number }, []>(
					`SELECT EXISTS (SELECT 1 FROM ${hasCheckoutTables(database) ? "checkout_graphs" : "graphs"} WHERE url <> 'app:') AS served`,
				)
				.get()?.served === 1;
		return {
			runs,
			served,
			...(last
				? {
						lastRun: {
							graph: last.graph_id,
							run: last.name,
							startedAt: last.started_at,
							status: shownStatusOf({
								status: last.status,
								threadStatus: last.thread_status ?? undefined,
								interrupt: last.interrupt,
							}),
						},
					}
				: {}),
			graphRunning: running,
		};
	} catch {
		// a home with no tables yet
		return EMPTY;
	} finally {
		database.close();
	}
}
