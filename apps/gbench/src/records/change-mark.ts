// The records' change mark: what the live feed compares to know that something was written, by this process or another.
import type { Database } from "bun:sqlite";

/** Changes when another connection writes, never with this one's own writes. */
const othersMarkOf = (database: Database): number =>
	database.query<{ data_version: number }, []>("PRAGMA data_version").get()
		?.data_version ?? 0;

/** Changes on every write, this connection's (`total_changes()`) or another's (`PRAGMA data_version`). */
export const changeMarkOf = (database: Database): string => {
	const mine =
		database
			.query<{ changes: number }, []>("SELECT total_changes() AS changes")
			.get()?.changes ?? 0;
	return `${mine}:${othersMarkOf(database)}`;
};
