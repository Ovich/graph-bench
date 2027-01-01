// An ended run's dollars, kept once its captured calls are in (P-2): a start reads them back instead of pricing every run
// the cap counts again from its calls. Each is kept with the prices it was worked out at; another price table reads none.
import type { Database } from "bun:sqlite";
import { forgetting } from "./forgotten";

export const RUN_DOLLARS_TABLE = `
CREATE TABLE IF NOT EXISTS run_dollars (
	run_id TEXT PRIMARY KEY, dollars REAL NOT NULL, prices TEXT NOT NULL
) WITHOUT ROWID;
`;

export function runDollarsReadsOf(database: Database) {
	return {
		runDollars: {
			/** Every ended run's dollars worked out at `prices`, by its runId. */
			pricedAt: (prices: string): Map<string, number> =>
				new Map(
					database
						.query<{ run_id: string; dollars: number }, [string]>(
							"SELECT run_id, dollars FROM run_dollars WHERE prices = ?",
						)
						.all(prices)
						.map((row) => [row.run_id, row.dollars]),
				),
		},
	};
}

export function runDollarsWritesOf(database: Database) {
	return {
		runDollars: {
			...runDollarsReadsOf(database).runDollars,
			keep: (runId: string, dollars: number, prices: string) => {
				database.run(
					"INSERT OR REPLACE INTO run_dollars (run_id, dollars, prices) VALUES (?, ?, ?)",
					[runId, dollars, prices],
				);
			},
			/** A purge deleted captured calls or runs: every run is priced again from what is left (T93). */
			forget: () => {
				forgetting(
					database,
					() => database.run("DELETE FROM run_dollars").changes,
				);
			},
		},
	};
}
