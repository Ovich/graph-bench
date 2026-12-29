// What belongs to one checkout of the project, not to the project: the servers it attached and the graphs attached from
// them, so two checkouts serving the same graph each keep their own. The runs, calls and experiments are the project's.
import type { Database } from "bun:sqlite";
import type {
	AgentServerState,
	ReachabilityState,
} from "@graph-bench/contracts";

type ServerLanguage = "js" | "python";
/** How a server was first attached (field-019#D7): the URL given to gbench, the start probe, or `gbench attach`. */
export type AttachSource = NonNullable<AgentServerState["attachedBy"]>;

export interface ServerRow {
	url: string;
	language: ServerLanguage;
	state: ReachabilityState;
	since: string;
	/** When it was first attached; absent for a row from before 0.1.9. */
	attachedAt?: string;
	attachedBy?: AttachSource;
}

export interface GraphRow {
	graphId: string;
	url: string;
	language: ServerLanguage;
	state: ReachabilityState | "gone";
	since: string;
}

type StoredServer = Omit<ServerRow, "attachedAt" | "attachedBy"> & {
	attached_at: string | null;
	attached_by: AttachSource | null;
};
type StoredGraph = Omit<GraphRow, "graphId"> & { graph_id: string };

const serverRow = (row: StoredServer): ServerRow => ({
	url: row.url,
	language: row.language,
	state: row.state,
	since: row.since,
	...(row.attached_at ? { attachedAt: row.attached_at } : {}),
	...(row.attached_by ? { attachedBy: row.attached_by } : {}),
});
const graphRow = (row: StoredGraph): GraphRow => ({
	graphId: row.graph_id,
	url: row.url,
	language: row.language,
	state: row.state,
	since: row.since,
});

/** One checkout of a project: `project` is the folder naming the records, whose rows from before checkouts are its own. */
export interface CheckoutOf {
	checkout: string;
	project: string;
}

export const hasCheckoutTables = (database: Database): boolean =>
	database
		.query("SELECT 1 FROM sqlite_master WHERE name = 'checkout_graphs'")
		.get() !== null;

/**
 * Made once, filled from `servers` and `graphs`, which stay for a build that knows no checkout: schema 9 holds both.
 * Made and filled together, so a later open never fills them again (a server detached since would come back).
 */
export function makeCheckoutTables(database: Database, project: string): void {
	if (hasCheckoutTables(database)) return;
	database.transaction(() => {
		database.run(`CREATE TABLE checkout_servers (
			checkout TEXT NOT NULL, url TEXT NOT NULL, language TEXT NOT NULL, state TEXT NOT NULL, since TEXT NOT NULL,
			attached_at TEXT, attached_by TEXT, PRIMARY KEY (checkout, url)
		)`);
		database.run(`CREATE TABLE checkout_graphs (
			checkout TEXT NOT NULL, graph_id TEXT NOT NULL, url TEXT NOT NULL, language TEXT NOT NULL, state TEXT NOT NULL,
			since TEXT NOT NULL, PRIMARY KEY (checkout, graph_id)
		)`);
		database.run(
			"INSERT INTO checkout_servers SELECT ?, url, language, state, since, attached_at, attached_by FROM servers",
			[project],
		);
		database.run(
			"INSERT INTO checkout_graphs SELECT ?, graph_id, url, language, state, since FROM graphs",
			[project],
		);
	})();
}

export function attachedReadsOf(
	database: Database,
	{ checkout, project }: CheckoutOf,
) {
	// made once and never dropped: asked once seen, not at each read of the watch's each second (T19)
	let madeSeen = false;
	const isMade = () => {
		madeSeen ||= hasCheckoutTables(database);
		return madeSeen;
	};
	/** A database no instance of this build opened yet has the project's own rows only. */
	const rowsOf = <Row>(table: "servers" | "graphs", order: string): Row[] => {
		if (isMade())
			return database
				.query<Row, [string]>(
					`SELECT * FROM checkout_${table} WHERE checkout = ? ORDER BY ${order}`,
				)
				.all(checkout);
		return checkout === project
			? database
					.query<Row, []>(`SELECT * FROM ${table} ORDER BY ${order}`)
					.all()
			: [];
	};
	const graphs = () => rowsOf<StoredGraph>("graphs", "graph_id").map(graphRow);
	return {
		servers: {
			list: (): ServerRow[] =>
				rowsOf<StoredServer>("servers", "url").map(serverRow),
			/** The URLs the project's other checkouts attached, up or not. */
			elsewhere: (): string[] =>
				isMade()
					? database
							.query<{ url: string }, [string]>(
								"SELECT url FROM checkout_servers WHERE checkout != ?",
							)
							.all(checkout)
							.map(({ url }) => url)
					: [],
		},
		graphs: {
			list: graphs,
			get: (graphId: string): GraphRow | undefined =>
				graphs().find((graph) => graph.graphId === graphId),
			/** The language a graph runs in, whichever checkout attached it: a recorded run is the project's. */
			languageOf: (graphId: string): ServerLanguage | undefined =>
				graphs().find((graph) => graph.graphId === graphId)?.language ??
				database
					.query<{ language: ServerLanguage }, [string]>(
						"SELECT language FROM checkout_graphs WHERE graph_id = ? LIMIT 1",
					)
					.get(graphId)?.language,
		},
	};
}

export function attachedWritesOf(
	database: Database,
	at: CheckoutOf,
	now: () => string,
) {
	const { checkout } = at;
	const reads = attachedReadsOf(database, at);
	/** `since` moves only when the state changes. */
	const sinceOf = (
		held: { state: string; since: string } | undefined,
		state: string,
	) => (held?.state === state ? held.since : now());
	return {
		servers: {
			...reads.servers,
			upsert: (server: Omit<ServerRow, "since" | "attachedAt">) => {
				// the first attach's source and time are kept by every later write of the row, but that one the start probe found,
				// attached on purpose since, says so
				const held = reads.servers.list().find((row) => row.url === server.url);
				const onPurpose =
					server.attachedBy === "probe" ? undefined : server.attachedBy;
				const attachedBy =
					(held?.attachedBy === "probe" ? onPurpose : undefined) ??
					held?.attachedBy ??
					server.attachedBy ??
					null;
				database.run(
					"INSERT OR REPLACE INTO checkout_servers (checkout, url, language, state, since, attached_at, attached_by) VALUES (?, ?, ?, ?, ?, ?, ?)",
					[
						checkout,
						server.url,
						server.language,
						server.state,
						sinceOf(held, server.state),
						held?.attachedAt ?? (attachedBy === null ? null : now()),
						attachedBy,
					],
				);
			},
			/** A server no graph is attached from any more is not kept (see-graph#D1, v4-F2). */
			remove: (url: string) => {
				database.run(
					"DELETE FROM checkout_servers WHERE checkout = ? AND url = ?",
					[checkout, url],
				);
			},
			/** A server that answers at another URL (field-019#D17): its row and its graphs' rows re-pointed together, its attach source kept. */
			moveTo: (from: string, to: string) =>
				database.transaction(() => {
					for (const table of ["checkout_servers", "checkout_graphs"])
						database.run(
							`UPDATE ${table} SET url = ? WHERE checkout = ? AND url = ?`,
							[to, checkout, from],
						);
				})(),
		},
		graphs: {
			...reads.graphs,
			upsert: (graph: Omit<GraphRow, "since">) => {
				database.run(
					"INSERT OR REPLACE INTO checkout_graphs (checkout, graph_id, url, language, state, since) VALUES (?, ?, ?, ?, ?, ?)",
					[
						checkout,
						graph.graphId,
						graph.url,
						graph.language,
						graph.state,
						sinceOf(reads.graphs.get(graph.graphId), graph.state),
					],
				);
			},
			/** `gbench detach` (field-019#D16): the attachment only; the graph's runs, calls, labs and captures stay. */
			remove: (graphId: string) => {
				database.run(
					"DELETE FROM checkout_graphs WHERE checkout = ? AND graph_id = ?",
					[checkout, graphId],
				);
			},
		},
	};
}
