// Readings of the records kept until something is written, by this process or another: an answer that asks the same
// reading many times makes it once, and so do the answers between two writes. Nothing to clear, so nothing is stale.
import type { Database } from "bun:sqlite";

/** Changes on every write, this connection's (`total_changes()`) or another's (`PRAGMA data_version`). */
export const changeMarkOf = (database: Database): string => {
	const own =
		database
			.query<{ changes: number }, []>("SELECT total_changes() AS changes")
			.get()?.changes ?? 0;
	const other =
		database.query<{ data_version: number }, []>("PRAGMA data_version").get()
			?.data_version ?? 0;
	return `${own}:${other}`;
};

const readingsOf = new WeakMap<
	Database,
	{ mark: string; readings: Map<string, unknown> }
>();

/** The reading under this name since the last write, else read now. What it returns is shared: never changed by a reader. */
export function keptUntilWrite<Reading>(
	database: Database,
	name: string,
	read: () => Reading,
): Reading {
	const mark = changeMarkOf(database);
	let held = readingsOf.get(database);
	if (held?.mark !== mark) {
		held = { mark, readings: new Map() };
		readingsOf.set(database, held);
	}
	if (!held.readings.has(name)) held.readings.set(name, read());
	return held.readings.get(name) as Reading;
}
