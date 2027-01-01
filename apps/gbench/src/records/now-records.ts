// What runs now, in the records (page-apart#D4): written by the machinery for whoever shows it from another thread, each key
// by its one writer, whole, only when it differs, and after the record its change speaks of: a view may be late, never
// ahead. No decision is taken from it. A bench that starts clears it: rows left are those of one that was killed.
import type { Database } from "bun:sqlite";
import type { CliStatus, InstanceState } from "@graph-bench/contracts";
import type { HeldSample } from "./experiments-records";

/** What a line does now; since when, epoch ms. */
export interface LineStep {
	what: "getting ready" | "replaying" | "waiting on the rate limit" | "judging";
	since: number;
}

/** What is under way in an experiment's place, written by `experiment/work.ts`. */
export interface UnderwayNow {
	/** The line at work: as typed, and the version it works on once it knows it. */
	line?: { typed: string; version?: string };
	doing: string;
	step?: LineStep;
	/** A rate limit's next try, epoch ms. */
	nextTry?: number;
	/** The replays sent, not back; since when, epoch ms. */
	out: { id: string; at: number }[];
	/** The replay sent once one of those out is back. */
	next?: { n: number } & Omit<HeldSample, "sampleId">;
	/** The newest comparison there was when it began. */
	before: number;
	began?: { line: string; at: number; recordedAt: number; sentAt?: number };
}

/** What the page's poll says that is in no record, written by `instance/now-watch.ts`. */
export type BenchNow = Pick<
	InstanceState,
	"project" | "langgraphConfig" | "servers" | "notAttached"
> & {
	/** The CLI's own status lines (`pageCliStatusOf`). */
	status: CliStatus;
	/** The checkout used last, whose files (`langgraph.json`, `gbench.json`, the commits) the readings look at. */
	folder: string;
};

/** A lab's sends in flight, by variant, written by `lab/send-room.ts`. */
export interface LabNow {
	inFlight: Record<string, number>;
}

/** The project's dollars held by runs under way, written by `cost/spending-cap.ts`. */
export interface HeldNow {
	dollars: number;
}

/** The table and its own mark, `now`, which no topic names; made at open, once `table_marks` is, no schema bump (page-apart#D9). */
export const NOW_TABLE = `
CREATE TABLE IF NOT EXISTS now (key TEXT PRIMARY KEY, state TEXT NOT NULL) WITHOUT ROWID;
${["INSERT", "UPDATE", "DELETE"]
	.map(
		(
			write,
		) => `CREATE TRIGGER IF NOT EXISTS now_marked_on_${write.toLowerCase()} AFTER ${write} ON now
BEGIN INSERT INTO table_marks (name, n) VALUES ('now', 1) ON CONFLICT (name) DO UPDATE SET n = n + 1; END;`,
	)
	.join("\n")}
`;

const lineKey = (place: string) => `line:${place}`;
const labKey = (name: string) => `lab:${name}`;

const stateOf = (database: Database, key: string): string | undefined =>
	database
		.query<{ state: string }, [string]>("SELECT state FROM now WHERE key = ?")
		.get(key)?.state;

/** `isBenchUp`: whether the bench holding these records runs; else what a killed one left is told to nobody. */
export function nowReadsOf(database: Database, isBenchUp: boolean) {
	// records no bench of this build opened yet have no such table
	let madeSeen = false;
	const isMade = () => {
		madeSeen ||=
			database
				.query(
					"SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'now'",
				)
				.get() !== null;
		return madeSeen;
	};
	const told = <State>(key: string): State | undefined => {
		const state = isBenchUp && isMade() ? stateOf(database, key) : undefined;
		return state === undefined ? undefined : (JSON.parse(state) as State);
	};
	return {
		now: {
			/** What runs in an experiment's place. */
			line: (place: string) => told<UnderwayNow>(lineKey(place)),
			bench: () => told<BenchNow>("bench"),
			lab: (name: string) => told<LabNow>(labKey(name)),
			held: () => told<HeldNow>("held"),
			/** Moves with each write of it. */
			mark: (): string =>
				isMade()
					? `${
							database
								.query<{ n: number }, []>(
									"SELECT n FROM table_marks WHERE name = 'now'",
								)
								.get()?.n ?? 0
						}`
					: "",
		},
	};
}

export function nowWritesOf(database: Database) {
	/** The key's whole state; undefined: there is none any more. */
	const keep = (key: string, state: object | undefined): void => {
		const said = state && JSON.stringify(state);
		if (said === stateOf(database, key)) return;
		if (said === undefined)
			database.run("DELETE FROM now WHERE key = ?", [key]);
		else
			database.run("INSERT OR REPLACE INTO now (key, state) VALUES (?, ?)", [
				key,
				said,
			]);
	};
	return {
		now: {
			...nowReadsOf(database, true).now,
			keepLine: (place: string, state: UnderwayNow | undefined) =>
				keep(lineKey(place), state),
			keepBench: (state: BenchNow) => keep("bench", state),
			keepLab: (name: string, state: LabNow | undefined) =>
				keep(labKey(name), state),
			keepHeld: (state: HeldNow | undefined) => keep("held", state),
			/** A bench that starts: nothing is under way yet. */
			clear: (): void => {
				database.run("DELETE FROM now");
			},
		},
	};
}
