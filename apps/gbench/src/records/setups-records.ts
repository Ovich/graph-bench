// The experiments drafted or dry-run and not started yet (store-capture §15, slice 3): one row per file, what the page
// shows of its setup and the cases the dry run would pin. What a setup is for is `experiment/`'s; this is only its rows.
import type { Database } from "bun:sqlite";
import type { ExperimentSetup } from "@graph-bench/contracts";

/** A setup as kept: what the page shows, and the cases its last dry run chose, by name. */
type SetupRecord = ExperimentSetup & {
	/** The file's absolute path: the setup's key. */
	path: string;
	chosen?: string[];
};

export const SETUPS_TABLE = `
CREATE TABLE IF NOT EXISTS experiment_setups (path TEXT PRIMARY KEY, setup TEXT NOT NULL) WITHOUT ROWID;
`;

export function setupReadsOf(database: Database) {
	return {
		setups: {
			get: (path: string): SetupRecord | undefined => {
				const row = database
					.query<{ setup: string }, [string]>(
						"SELECT setup FROM experiment_setups WHERE path = ?",
					)
					.get(path);
				return row ? (JSON.parse(row.setup) as SetupRecord) : undefined;
			},
			/** Newest first. */
			list: (): SetupRecord[] =>
				database
					.query<{ setup: string }, []>("SELECT setup FROM experiment_setups")
					.all()
					.map((row) => JSON.parse(row.setup) as SetupRecord)
					.sort((one, other) => other.at.localeCompare(one.at)),
			/** How many there are, none read. */
			count: (): number =>
				database
					.query<{ count: number }, []>(
						"SELECT COUNT(*) AS count FROM experiment_setups",
					)
					.get()?.count ?? 0,
		},
	};
}

export function setupWritesOf(database: Database) {
	return {
		setups: {
			...setupReadsOf(database).setups,
			put: (setup: SetupRecord) =>
				database.run(
					"INSERT OR REPLACE INTO experiment_setups (path, setup) VALUES (?, ?)",
					[setup.path, JSON.stringify(setup)],
				),
			/** Started: its experiment shows it from now on. */
			drop: (path: string) =>
				database.run("DELETE FROM experiment_setups WHERE path = ?", [path]),
		},
	};
}
