// The project's experiments in the records (node-replay §3 experiment/): what each is made of, the samples its rounds
// hold (replayed under it, or reused), the person's answers, and notes on samples. What they mean is `experiment/`'s.
import type { Database } from "bun:sqlite";
import type {
	ExperimentFile,
	ExperimentPhase,
	Rubric,
} from "@graph-bench/contracts";

/** What an experiment is made of: its file as last taken, and what it holds. */
export interface ExperimentSetup {
	/** Where its file is, and what it said when it was last taken. */
	file: { path: string; read: ExperimentFile };
	/** How many replays a case it asks of every version. */
	replays: number;
	/** Its cases to work on and those held back, by name. */
	cases: { tuning: string[]; test?: string[] };
	/** Version names, the original first. */
	versions: string[];
	/** The commit the original was when it started: what it is measured from, whatever was pinned since. */
	original: string;
	/** The questions in force; from their first change on, every set that held, it last. */
	rubric: Rubric;
	rubrics?: Rubric[];
	/** The replays of cases worked on that were made to confirm a version, by sample id: no verdict of a `try` reads them. */
	fresh?: string[];
	/** How many of its replays ran past the time limit, by `<set>/<version>`. */
	tooLong?: Record<string, number>;
	/** `<case>/<version>`, once each time a replay of it ran past the limit. */
	/** Why a case's replay last failed on a version, not by its doing, by `<case>/<version>`. */
	failedSo?: Record<string, string>;
	hung?: string[];
	/** The versions set aside: kept and read, never judged again, never the best (`gbench set-aside`). */
	setAside?: string[];
}

export interface ExperimentRecord {
	n: number;
	question: string;
	state: ExperimentPhase;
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
	state: ExperimentPhase;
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
			/** The one that runs, when any: one at a time. */
			running: (): ExperimentRecord | undefined => {
				const row = database
					.query<Row, []>(
						"SELECT * FROM experiments WHERE state = 'running' ORDER BY n DESC LIMIT 1",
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
			add: (question: string, setup: ExperimentSetup): ExperimentRecord => {
				const { lastInsertRowid } = database.run(
					"INSERT INTO experiments (question, state, setup, opened) VALUES (?, 'running', ?, ?)",
					[question, JSON.stringify(setup), now()],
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
			state: (n: number, state: ExperimentPhase) => {
				database.run(
					"UPDATE experiments SET state = ?, ended = ? WHERE n = ?",
					[state, state === "ended" ? now() : null, n],
				);
			},
			/** One that replayed nothing, gone as if never started. */
			remove: (n: number) => {
				database.run("DELETE FROM experiments WHERE n = ?", [n]);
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
