// What a view is read from, as a topic whose mark moves when it is written (G-2): `records`, any write (the change mark);
// `experiments`, the tables an experiment's views read; `spend`, those the spend reads besides the runs. A table's writes
// are counted by triggers, so a write of any connection moves its topics, as the change mark does; a recording's writes
// (runs, calls, captured calls) move `records` alone. `markOfTopic` is the one place a view asks: a change bus keyed by
// topic can take its place.
import type { Database } from "bun:sqlite";
import { changeMarkOf } from "./change-mark";

/** The tables the experiments' views read: what moves their mark. */
const EXPERIMENT_READ_TABLES = [
	"experiments",
	"experiment_samples",
	"experiment_setups",
	"samples",
	"sample_calls",
	"comparisons",
	"judgements",
	"calibration_draws",
	"decisions",
	"versions",
	"cases",
	"meta",
] as const;

/** The tables the spend is read from besides the runs: the experiments' samples, the labs' tries, the cap in meta. */
const SPEND_READ_TABLES = ["samples", "sample_calls", "tries", "meta"] as const;

const MARKED_TABLES = [
	...new Set([...EXPERIMENT_READ_TABLES, ...SPEND_READ_TABLES]),
];

type MarkedTable = (typeof MARKED_TABLES)[number];

/** A meta row the capture intake writes each read (a file's offset, its open roots) is no experiment's: it moves nothing. */
const whenOf = (table: MarkedTable, write: string): string =>
	table === "meta"
		? ` WHEN ${write === "DELETE" ? "OLD" : "NEW"}.key NOT LIKE 'capture\\_%' ESCAPE '\\'`
		: "";

/** The tables an experiment's own rows are in, and how a row (`NEW` or `OLD`) names its experiments. */
const EXPERIMENT_OF: Partial<Record<MarkedTable, (row: string) => string>> = {
	experiments: (row) => `SELECT ${row}.n AS n`,
	experiment_samples: (row) => `SELECT ${row}.experiment AS n`,
	comparisons: (row) => `SELECT ${row}.experiment AS n`,
	calibration_draws: (row) => `SELECT ${row}.experiment AS n`,
	decisions: (row) => `SELECT ${row}.experiment AS n`,
	judgements: (row) =>
		`SELECT experiment AS n FROM comparisons WHERE n = ${row}.comparison`,
	samples: (row) =>
		`SELECT DISTINCT experiment AS n FROM experiment_samples WHERE sample_id = ${row}.id`,
	sample_calls: (row) =>
		`SELECT DISTINCT experiment AS n FROM experiment_samples WHERE sample_id = ${row}.sample_id`,
};

/** A new sample is no experiment's until it is held (`experiment_samples`): its own insert moves none. */
const isCounted = (table: string, write: string): boolean =>
	write !== "INSERT" || !["samples", "sample_calls"].includes(table);

/** An experiment's own count, `exp:<n>`: moved by a write of its rows, by no other experiment's. */
const EXPERIMENT_MARKS = Object.entries(EXPERIMENT_OF)
	.flatMap(([table, experimentOf]) =>
		["INSERT", "UPDATE", "DELETE"]
			.filter((write) => isCounted(table, write))
			.map(
				(
					write,
				) => `CREATE TRIGGER IF NOT EXISTS ${table}_marked_its_experiment_on_${write.toLowerCase()} AFTER ${write} ON ${table}
BEGIN INSERT INTO table_marks (name, n) SELECT 'exp:' || its.n, 1 FROM (${experimentOf(write === "DELETE" ? "OLD" : "NEW")}) its WHERE true ON CONFLICT (name) DO UPDATE SET n = n + 1; END;`,
			),
	)
	.join("\n");

/** The counts and the triggers that move them, made at open (`IF NOT EXISTS`: an existing home gains them in place). */
export const TABLE_MARKS = `
CREATE TABLE IF NOT EXISTS table_marks (name TEXT PRIMARY KEY, n INTEGER NOT NULL) WITHOUT ROWID;
${MARKED_TABLES.flatMap((table) =>
	["INSERT", "UPDATE", "DELETE"].map(
		(
			write,
		) => `CREATE TRIGGER IF NOT EXISTS ${table}_marked_on_${write.toLowerCase()} AFTER ${write} ON ${table}${whenOf(table, write)}
BEGIN INSERT INTO table_marks (name, n) VALUES ('${table}', 1) ON CONFLICT (name) DO UPDATE SET n = n + 1; END;`,
	),
).join("\n")}
${EXPERIMENT_MARKS}
INSERT OR IGNORE INTO table_marks (name, n) SELECT 'exp:' || n, 0 FROM experiments;
`;

/** What the tables' writes stand at: a read that names its own tables moves with no other's. Records opened before the counts were made (a read-only reader's) answer the change mark. */
export function tablesMarkOf(
	database: Database,
	tables: readonly (MarkedTable | `exp:${number}`)[],
): string {
	try {
		return database
			.query<{ name: string; n: number }, string[]>(
				`SELECT name, n FROM table_marks WHERE name IN (${tables.map(() => "?").join(", ")}) ORDER BY name`,
			)
			.all(...tables)
			.map(({ name, n }) => `${name}:${n}`)
			.join(" ");
	} catch {
		return changeMarkOf(database);
	}
}

/** What a view may be read from. */
export type ChangeTopic = "records" | "experiments" | "spend";

const TOPIC_TABLES: Record<
	Exclude<ChangeTopic, "records">,
	readonly MarkedTable[]
> = {
	experiments: EXPERIMENT_READ_TABLES,
	spend: SPEND_READ_TABLES,
};

/** What the topic's writes stand at: moves on every write to it, never on another topic's. */
export const markOfTopic = (database: Database, topic: ChangeTopic): string =>
	topic === "records"
		? changeMarkOf(database)
		: tablesMarkOf(database, TOPIC_TABLES[topic]);

/** What experiment `n` alone is read from: its rows, the cases and the versions. */
export function markOfExperiment(database: Database, n: number): string {
	const mark = tablesMarkOf(database, [`exp:${n}`, "cases", "versions"]);
	// written by a bench from before these counts, it has none: any write may be its
	return mark.includes(`exp:${n}:`) ? mark : changeMarkOf(database);
}

/** A read kept while what it is read from stands as it was: the records (by default), a topic, or a mark of its own. */
type KeptUntilChanged = <T>(
	key: string,
	read: () => T,
	readFrom?: ChangeTopic | (() => string),
) => T;

/** The most reads kept at once: a view reads tens (an experiment's comparisons, its versions' samples). */
const KEPT_READS_MOST = 256;

const keptOfDatabase = new WeakMap<
	Database,
	Map<string, { mark: string; value: unknown }>
>();

/**
 * P-2: the reads one view repeats (an experiment's comparisons, parsed; its samples' heads; the spend) made once per
 * change of what they are read from, every view after it reading them from memory. What is kept is shared: never changed
 * in place. G-2: a read of the experiments' tables names their mark, so a recording's writes keep it.
 */
export const keptUntilChangedOf =
	(database: Database): KeptUntilChanged =>
	<T>(
		key: string,
		read: () => T,
		readFrom: ChangeTopic | (() => string) = "records",
	): T => {
		const markOf =
			typeof readFrom === "function"
				? readFrom
				: () => markOfTopic(database, readFrom);
		let kept = keptOfDatabase.get(database);
		if (!kept) {
			kept = new Map();
			keptOfDatabase.set(database, kept);
		}
		const held = kept.get(key);
		if (held && held.mark === markOf()) return held.value as T;
		const value = read();
		// the read itself may write (a reprice): kept under the mark it leaves
		kept.delete(key);
		kept.set(key, { mark: markOf(), value });
		// no cache without a bound: past it, the oldest read kept goes
		if (kept.size > KEPT_READS_MOST)
			kept.delete(kept.keys().next().value as string);
		return value;
	};
