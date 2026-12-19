// The project's experiments in the records (node-replay §3 experiment/): what each is made of, the samples its rounds
// hold (replayed under it, or reused), the person's answers, and notes on samples. What they mean is `experiment/`'s.
import type { Database } from "bun:sqlite";
import type { ExperimentFile, Rubric } from "@graph-bench/contracts";

/** Stored: a draft until the yes, then running, paused or ended; the phases the page shows beyond these are computed. */
export type ExperimentStored = "draft" | "running" | "paused" | "ended";

/** What an experiment is made of: its file as last taken; one from before the file, what its setup held. */
export interface ExperimentSetup {
	/** Where its file is, and what it said when it was last taken. */
	file?: { path: string; read: ExperimentFile };
	/** How many replays a case it asks of every version. */
	replays?: number;
	/** Its cases to work on and those held back, by name; before the file, each set's tag. */
	cases?: { tuning: string | string[]; test?: string | string[] };
	/** Version names, the original first. */
	versions?: string[];
	/** The questions in force; from their first change on, every set that held, it last. */
	rubric?: Rubric;
	rubrics?: (Rubric & { words?: string })[];
	/** The replays of cases worked on that were made to confirm a version, by sample id: no verdict of a `try` reads them. */
	fresh?: string[];
	/** How many of its replays ran past the time limit, by `<set>/<version>`. */
	tooLong?: Record<string, number>;
	/** `<case>/<version>`, once each time a replay of it ran past the limit. */
	hung?: string[];
}

export interface ExperimentRecord {
	n: number;
	question: string;
	why?: string;
	state: ExperimentStored;
	setup: ExperimentSetup;
	opened: string;
	ended?: string;
}

/** One sample a round holds: `k` of its case on its version; the sample's id names another experiment when reused. */
export interface HeldSample {
	caseName: string;
	version: string;
	k: number;
	sampleId: string;
}

interface Row {
	n: number;
	question: string;
	why: string | null;
	state: ExperimentStored;
	setup: string;
	opened: string;
	ended: string | null;
}

interface HeldRow {
	case_name: string;
	version: string;
	k: number;
	sample_id: string;
}

const experimentOf = (row: Row): ExperimentRecord => ({
	n: row.n,
	question: row.question,
	...(row.why === null ? {} : { why: row.why }),
	state: row.state,
	setup: JSON.parse(row.setup) as ExperimentSetup,
	opened: row.opened,
	...(row.ended === null ? {} : { ended: row.ended }),
});

const heldOf = (row: HeldRow): HeldSample => ({
	caseName: row.case_name,
	version: row.version,
	k: row.k,
	sampleId: row.sample_id,
});

export function experimentReadsOf(database: Database) {
	return {
		experiments: {
			get: (n: number): ExperimentRecord | undefined => {
				const row = database
					.query<Row, [number]>("SELECT * FROM experiments WHERE n = ?")
					.get(n);
				return row ? experimentOf(row) : undefined;
			},
			/** Newest first. */
			list: (): ExperimentRecord[] =>
				database
					.query<Row, []>("SELECT * FROM experiments ORDER BY n DESC")
					.all()
					.map(experimentOf),
			/** How many there are (the rail's count). */
			count: (): number =>
				database
					.query<{ count: number }, []>(
						"SELECT COUNT(*) AS count FROM experiments",
					)
					.get()?.count ?? 0,
			/** The one not ended, when any: one is open at a time. */
			open: (): ExperimentRecord | undefined => {
				const row = database
					.query<Row, []>(
						"SELECT * FROM experiments WHERE state != 'ended' ORDER BY n DESC LIMIT 1",
					)
					.get();
				return row ? experimentOf(row) : undefined;
			},
			/** The samples its rounds hold, by case, version and k. */
			held: (n: number): HeldSample[] =>
				database
					.query<HeldRow, [number]>(
						"SELECT case_name, version, k, sample_id FROM experiment_samples WHERE experiment = ? ORDER BY case_name, version, k",
					)
					.all(n)
					.map(heldOf),
		},
	};
}

export function experimentWritesOf(database: Database, now: () => string) {
	const reads = experimentReadsOf(database);
	return {
		experiments: {
			...reads.experiments,
			add: (
				question: string,
				setup: ExperimentSetup,
				state: ExperimentStored = "running",
			): ExperimentRecord => {
				const at = now();
				const { lastInsertRowid } = database.run(
					"INSERT INTO experiments (question, state, setup, opened) VALUES (?, ?, ?, ?)",
					[question, state, JSON.stringify(setup), at],
				);
				return reads.experiments.get(
					Number(lastInsertRowid),
				) as ExperimentRecord;
			},
			setup: (n: number, setup: ExperimentSetup) => {
				database.run("UPDATE experiments SET setup = ? WHERE n = ?", [
					JSON.stringify(setup),
					n,
				]);
			},
			/** What the person wants to see, worded anew. */
			question: (n: number, words: string) => {
				database.run("UPDATE experiments SET question = ? WHERE n = ?", [
					words,
					n,
				]);
			},
			state: (n: number, state: ExperimentStored) => {
				database.run(
					"UPDATE experiments SET state = ?, ended = ? WHERE n = ?",
					[state, state === "ended" ? now() : null, n],
				);
			},
			hold: (n: number, held: HeldSample) => {
				database.run(
					"INSERT INTO experiment_samples (experiment, case_name, version, k, sample_id) VALUES (?, ?, ?, ?, ?)",
					[n, held.caseName, held.version, held.k, held.sampleId],
				);
			},
		},
	};
}
