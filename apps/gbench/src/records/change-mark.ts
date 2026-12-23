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

/** A read kept while the records stand as they were: dropped on the next write, this connection's or another's. */
type KeptUntilChanged = <T>(key: string, read: () => T) => T;

/** The most reads kept under one mark: a view reads tens (an experiment's comparisons, its versions' samples). */
const KEPT_READS_MOST = 256;

const keptOfDatabase = new WeakMap<
	Database,
	{ mark: string; kept: Map<string, unknown> }
>();

/**
 * P-2: the reads one view repeats (an experiment's comparisons, parsed; its samples' heads; the spend) made once per
 * change of the records, every view after it reading them from memory. What is kept is shared: never changed in place.
 */
export const keptUntilChangedOf =
	(database: Database): KeptUntilChanged =>
	<T>(key: string, read: () => T): T => {
		const mark = changeMarkOf(database);
		let held = keptOfDatabase.get(database);
		if (held?.mark !== mark) {
			held = { mark, kept: new Map() };
			keptOfDatabase.set(database, held);
		}
		if (held.kept.has(key)) return held.kept.get(key) as T;
		const value = read();
		// no cache without a bound: past it, the oldest read kept goes
		if (held.kept.size >= KEPT_READS_MOST) {
			const [oldest] = held.kept.keys();
			if (oldest !== undefined) held.kept.delete(oldest);
		}
		// the read itself may write (a reprice): kept under the mark it leaves
		const after = changeMarkOf(database);
		if (after !== held.mark) {
			held = { mark: after, kept: new Map() };
			keptOfDatabase.set(database, held);
		}
		held.kept.set(key, value);
		return value;
	};
