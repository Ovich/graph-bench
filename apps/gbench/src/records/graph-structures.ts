// Each graph's definition as kept: LangGraph's own drawing of it, with its subgraphs' insides (`xray`) and without, from
// when it was first seen that way. A graph that went, or whose server is down, is still drawn; a run by its own.
import type { Database } from "bun:sqlite";
import type { GraphDrawing } from "@graph-bench/langgraph";

export const GRAPH_STRUCTURES_TABLE = `
CREATE TABLE IF NOT EXISTS graph_structures (
	graph_id TEXT NOT NULL, hash TEXT NOT NULL, xray TEXT NOT NULL, flat TEXT NOT NULL, first_seen TEXT NOT NULL, last_seen TEXT NOT NULL,
	PRIMARY KEY (graph_id, first_seen)
);
`;

/** What makes a definition another: its nodes and edges, however listed; what else a server or a hook says of them aside. */
const hashOf = ({ nodes, edges }: GraphDrawing): string =>
	Bun.hash(
		JSON.stringify([
			nodes.map(({ id }) => id).sort(),
			edges
				.map((edge) => `${edge.source} ${edge.target} ${!!edge.conditional}`)
				.sort(),
		]),
	).toString(36);

export const isSameStructure = (one: GraphDrawing, other: GraphDrawing) =>
	hashOf(one) === hashOf(other);

/** The one in force at a time (ISO), the oldest before any was. */
const inForce = (database: Database, graphId: string, at: string) =>
	database
		.query<
			Record<"hash" | "xray" | "flat" | "first_seen", string>,
			[string, string]
		>(
			`SELECT * FROM graph_structures WHERE graph_id = ?1 ORDER BY first_seen <= ?2 DESC,
					CASE WHEN first_seen <= ?2 THEN first_seen END DESC, first_seen LIMIT 1`,
		)
		.get(graphId, at);

export function graphStructureReadsOf(database: Database) {
	return {
		/** As it was at a time, the newest when none is given; none for a graph never drawn. */
		at: (
			graphId: string,
			{ xray, at = "9999" }: { xray: boolean; at?: string },
		): (GraphDrawing & { since: string }) | undefined => {
			const row = inForce(database, graphId, at);
			return row
				? {
						...(JSON.parse(xray ? row.xray : row.flat) as GraphDrawing),
						since: row.first_seen,
					}
				: undefined;
		},
		/** When it became another after `from`, up to `to`. */
		changesOf: (graphId: string, from: string, to: string): string[] =>
			database
				.query<{ at: string }, [string, string, string]>(
					"SELECT first_seen AS at FROM graph_structures WHERE graph_id = ? AND first_seen > ? AND first_seen <= ? ORDER BY first_seen",
				)
				.all(graphId, from, to)
				.map(({ at }) => at),
	};
}

export function graphStructureWritesOf(database: Database) {
	return {
		...graphStructureReadsOf(database),
		/** Seen so at that time: a new row where it is not as before. */
		keep: (
			graphId: string,
			drawn: { xray: GraphDrawing; flat: GraphDrawing },
			at: string,
		): void => {
			const hash = hashOf(drawn.xray);
			const before = inForce(database, graphId, at);
			if (before?.hash === hash && before.first_seen <= at)
				database.run(
					"UPDATE graph_structures SET last_seen = MAX(last_seen, ?) WHERE graph_id = ? AND first_seen = ?",
					[at, graphId, before.first_seen],
				);
			else
				database.run(
					"INSERT OR REPLACE INTO graph_structures (graph_id, hash, xray, flat, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?)",
					[
						graphId,
						hash,
						JSON.stringify(drawn.xray),
						JSON.stringify(drawn.flat),
						at,
						at,
					],
				);
		},
	};
}
