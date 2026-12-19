// A home's records summed up for the index (index slice #1242): read-only, three small queries, no project, no folder
// and no git, so a home whose folder is gone is summed up as well.
import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { type RunStatus, shownStatusOf } from "@graph-bench/contracts";
import { hasCheckoutTables } from "./checkout-records";
import { RECORDS_SCHEMA_VERSION } from "./consts";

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
