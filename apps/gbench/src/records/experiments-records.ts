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
	/** Sequential testing: the thread keys of waves 1…n, fixed at `start` (seqtest §2.3); wave 0 is each one's first case. */
	waves?: { conversations: string[][] };
	/** Sequential testing: each version's round in waves, by version name (seqtest §2.9). */
	rounds?: Record<string, RoundRecord>;
}

/** A version's round in waves as recorded: its quick look, each wave judged, each try, and its stop (seqtest §2.9). */
export interface RoundRecord {
	/** The cases of wave 0, each worked conversation's first. */
	wave0: string[];
	/** Each wave judged: the comparison drawn after it, when, and in which round. */
	done: { wave: number; comparison: number; at: string; round: number }[];
	tries: { at: string; endedAt?: string; quick?: true; full?: true }[];
	/** Final for a plain `try`; only `--full` continues it. */
	stopped?: {
		afterWave: number;
		why: "futility" | "guard";
		guard?: string;
		at: string;
	};
	/** With `--full`: the wave after which better was out of reach, the round going on. */
	outOfReachAfter?: number;
	continuedFull?: true;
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
			/** The names of the versions its rounds hold a sample of, those only looked at (`--only`) included. */
			heldVersions: (n: number): string[] =>
				database
					.query<{ version: string }, [number]>(
						"SELECT DISTINCT version FROM experiment_samples WHERE experiment = ? ORDER BY version",
					)
					.all(n)
					.map(({ version }) => version),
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
			/** A version's round in waves, recorded anew (seqtest §2.9); the rest of the setup as it is. */
			round: (n: number, version: string, round: RoundRecord) => {
				database
					.transaction(() => {
						const setup = reads.experiments.get(n)?.setup;
						if (!setup) return;
						database.run("UPDATE experiments SET setup = ? WHERE n = ?", [
							JSON.stringify({
								...setup,
								rounds: { ...setup.rounds, [version]: round },
							}),
							n,
						]);
					})
					.immediate();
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

/** What `purge exp:<n>` deleted of the experiment (T59b): its samples no other experiment holds, its comparisons. */
interface DeletedExperiment {
	samples: number;
	comparisons: number;
}

/**
 * Experiment `n` and every row of its own, in one transaction: its comparisons with their judgements, its calibration
 * draws and decisions, the samples replayed under it (`exp:<n>/…`) that no other experiment holds, with their calls and
 * answers. Its cases and versions stay: others share them.
 */
export function deleteExperiment(
	database: Database,
	n: number,
): DeletedExperiment {
	return database
		.transaction(() => {
			database.run(
				"CREATE TEMP TABLE IF NOT EXISTS purge_samples (id TEXT PRIMARY KEY)",
			);
			database.run("DELETE FROM temp.purge_samples");
			database.run(
				`INSERT INTO temp.purge_samples (id) SELECT id FROM samples WHERE id LIKE ?
					AND id NOT IN (SELECT sample_id FROM experiment_samples WHERE experiment <> ?)`,
				[`exp:${n}/%`, n],
			);
			for (const table of ["sample_calls", "sample_questions"])
				database.run(
					`DELETE FROM ${table} WHERE sample_id IN (SELECT id FROM temp.purge_samples)`,
				);
			const samples = database.run(
				"DELETE FROM samples WHERE id IN (SELECT id FROM temp.purge_samples)",
			).changes;
			database.run(
				"DELETE FROM judgements WHERE comparison IN (SELECT n FROM comparisons WHERE experiment = ?)",
				[n],
			);
			const comparisons = database.run(
				"DELETE FROM comparisons WHERE experiment = ?",
				[n],
			).changes;
			for (const table of [
				"calibration_draws",
				"decisions",
				"experiment_samples",
			])
				database.run(`DELETE FROM ${table} WHERE experiment = ?`, [n]);
			database.run("DELETE FROM experiments WHERE n = ?", [n]);
			database.run("DELETE FROM temp.purge_samples");
			return { samples, comparisons };
		})
		.immediate();
}
