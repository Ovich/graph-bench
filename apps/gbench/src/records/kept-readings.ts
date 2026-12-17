// Readings of the records kept in memory. Most until something is written, by this process or another: an answer that
// asks the same reading many times makes it once, and so do the answers between two writes. A reading that grows with an
// experiment is brought forward over a write instead: only what the write touched is read again.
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

/**
 * This connection's own log of the variants its writes touched: a try, a mark, a verdict, or the variant itself. SQLite
 * writes it, whichever code made the write; it is in memory and gone with the connection. Null: rows were deleted.
 */
const touches = (name: string, when: string, row: string, variant = row) =>
	`CREATE TEMP TRIGGER ${name} AFTER ${when} WHEN ${row} IS NOT NULL BEGIN INSERT INTO touched (variant) VALUES (${variant}); END;`;
const TOUCHED = [
	"CREATE TEMP TABLE touched (seq INTEGER PRIMARY KEY, variant TEXT);",
	...["tries", "grades", "verdicts"].flatMap((table) => [
		touches(`${table}_added`, `INSERT ON ${table}`, "NEW.variant"),
		touches(`${table}_changed`, `UPDATE ON ${table}`, "NEW.variant"),
		touches(`${table}_gone`, `DELETE ON ${table}`, "OLD.variant", "NULL"),
	]),
	touches("variant_changed", "UPDATE ON variants", "NEW.name"),
	touches("variant_gone", "DELETE ON variants", "OLD.name", "NULL"),
	// a lab of a failed call has no original: its first variant bears its name
	touches("lab_failed", "UPDATE OF error ON labs", "NEW.name"),
].join("\n");

interface Forward {
	reading: unknown;
	/** The last row of `touched` it knows. */
	seq: number;
	others: number;
}
const forwardOf = new WeakMap<Database, Map<string, Forward>>();

/**
 * The reading under this name, kept over writes: `forward` makes it again from the one held and the variants touched
 * since, and neither changes the one held, which a caller may still have. Read whole the first time, and whenever what
 * happened is not known for sure: another connection wrote, rows were deleted, or a transaction is open.
 */
export function broughtForward<Reading>(
	database: Database,
	name: string,
	whole: () => Reading,
	forward: (held: Reading, touched: ReadonlySet<string>) => Reading,
): Reading {
	// what a transaction wrote may yet be undone
	if (database.inTransaction) return whole();
	let readings = forwardOf.get(database);
	if (!readings) {
		database.run(TOUCHED);
		readings = new Map();
		forwardOf.set(database, readings);
	}
	const others = othersMarkOf(database);
	const held = readings.get(name);
	const touched = database
		.query<{ seq: number; variant: string | null }, [number]>(
			"SELECT seq, variant FROM touched WHERE seq > ? ORDER BY seq",
		)
		.all(held?.seq ?? lastTouched(database));
	const variants = new Set(touched.map((row) => row.variant));
	let reading: Reading;
	if (!held || held.others !== others || variants.has(null)) reading = whole();
	else if (variants.size === 0) return held.reading as Reading;
	else
		reading = forward(held.reading as Reading, variants as ReadonlySet<string>);
	readings.set(name, {
		reading,
		seq: touched.at(-1)?.seq ?? held?.seq ?? lastTouched(database),
		others,
	});
	return reading;
}

const lastTouched = (database: Database): number =>
	database
		.query<{ seq: number }, []>(
			"SELECT COALESCE(MAX(seq), 0) AS seq FROM touched",
		)
		.get()?.seq ?? 0;
