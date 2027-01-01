// How many times a purge deleted something of the runs: every reading kept over runs, in whichever thread, has it in its
// key. Moved in the delete's own transaction, never before it: a reading made meanwhile is kept under the old count.
import type { Database } from "bun:sqlite";

const FORGOTTEN_KEY = "forgotten";

export const forgottenOf = (database: Database): number =>
	Number(
		database
			.query<{ value: string }, [string]>(
				"SELECT value FROM meta WHERE key = ?",
			)
			.get(FORGOTTEN_KEY)?.value ?? 0,
	);

/** `rows`' delete, counted with it when it took any. */
export function forgetting(database: Database, rows: () => number): number {
	return database.transaction(() => {
		const gone = rows();
		if (gone) countForgotten(database);
		return gone;
	})();
}

export const countForgotten = (database: Database): void => {
	database.run(
		"INSERT INTO meta (key, value) VALUES (?, '1') ON CONFLICT (key) DO UPDATE SET value = CAST(value AS INTEGER) + 1",
		[FORGOTTEN_KEY],
	);
};
