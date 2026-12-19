// The project's experiments in the records (node-replay §3 experiment/): each one's wizard setup, the samples its rounds
// hold (replayed under it, or reused), the person's answers, and notes on samples. What they mean is `experiment/`'s.
import type { Database } from "bun:sqlite";
import type {
	ExperimentMandate,
	HumanAsk,
	Rubric,
	WizardStep,
} from "@graph-bench/contracts";

/** Stored: a draft until the yes, then running, paused or ended; the phases the page shows beyond these are computed. */
export type ExperimentStored = "draft" | "running" | "paused" | "ended";

/** What the wizard set so far, and the person's ok on each closed step. */
export interface ExperimentSetup {
	cases?: { tuning: string; test?: string };
	/** Version names, the original first. */
	versions?: string[];
	/** The rubric in force; from its first change on, every one that held, it last; and one the agent proposes. */
	rubric?: Rubric;
	rubrics?: (Rubric & { words?: string | undefined; proposed?: string })[];
	proposal?: Rubric | undefined;
	/** Those the person turned down: as proposed, their no, when, and how many rubrics held by then. */
	turnedDown?: { rubric: Rubric; words: string; at: string; held: number }[];
	mandate?: ExperimentMandate;
	/** The person's ok on each closed step, in their words (SH-3; none on an ok recorded before); the versions' with how many. */
	oks: { step: WizardStep; at: string; words?: string; versions?: number }[];
	/** How many samples a case its rounds asked for, by `<tag>/<version>` (`fresh/<version>`: on fresh tuning samples). */
	asked?: Record<string, number>;
	/** How many of its replays ran past the time limit, by the same key. */
	tooLong?: Record<string, number>;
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

/** A failure type the agent proposed for some of an experiment's notes, by note id (`<sample-id>#<n>`). */
export interface NoteType {
	name: string;
	notes: string[];
	at: string;
}

export interface SampleNote {
	sampleId: string;
	n: number;
	words: string;
	at: string;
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

interface AskRow {
	n: number;
	question: string;
	asked: string;
	answer: string | null;
	answered: string | null;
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

const askOf = (row: AskRow): HumanAsk => ({
	n: row.n,
	question: row.question,
	asked: row.asked,
	...(row.answer === null ? {} : { answer: row.answer }),
	...(row.answered === null ? {} : { answered: row.answered }),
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
			/** How many there are, and the draft's number while one is a draft (the rail's count, GP1 GUI-14). */
			tally: (): { count: number; draft?: number } => {
				const row = database
					.query<{ count: number; draft: number | null }, []>(
						"SELECT COUNT(*) AS count, MAX(CASE WHEN state = 'draft' THEN n END) AS draft FROM experiments",
					)
					.get();
				const count = row?.count ?? 0;
				return row?.draft == null ? { count } : { count, draft: row.draft };
			},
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
			/** The ids of every sample held by any experiment. */
			heldAnywhere: (): Set<string> =>
				new Set(
					database
						.query<{ sample_id: string }, []>(
							"SELECT sample_id FROM experiment_samples",
						)
						.all()
						.map((row) => row.sample_id),
				),
			asks: (n: number): HumanAsk[] =>
				database
					.query<AskRow, [number]>(
						"SELECT n, question, asked, answer, answered FROM experiment_asks WHERE experiment = ? ORDER BY n",
					)
					.all(n)
					.map(askOf),
		},
		notes: {
			of: (sampleId: string): SampleNote[] =>
				database
					.query<SampleNote, [string]>(
						"SELECT sample_id AS sampleId, n, words, at FROM sample_notes WHERE sample_id = ? ORDER BY n",
					)
					.all(sampleId),
		},
		noteTypes: {
			of: (experiment: number): NoteType[] =>
				database
					.query<{ name: string; notes: string; at: string }, [number]>(
						"SELECT name, notes, at FROM note_types WHERE experiment = ? ORDER BY at, name",
					)
					.all(experiment)
					.map((row) => ({ ...row, notes: JSON.parse(row.notes) })),
		},
	};
}

export function experimentWritesOf(database: Database, now: () => string) {
	const reads = experimentReadsOf(database);
	return {
		experiments: {
			...reads.experiments,
			add: (draft: {
				question: string;
				why?: string;
				setup: ExperimentSetup;
			}): ExperimentRecord => {
				const at = now();
				const { lastInsertRowid } = database.run(
					"INSERT INTO experiments (question, why, state, setup, opened) VALUES (?, ?, 'draft', ?, ?)",
					[draft.question, draft.why ?? null, JSON.stringify(draft.setup), at],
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
			/** Why it is run, said again. */
			why: (n: number, words: string) => {
				database.run("UPDATE experiments SET why = ? WHERE n = ?", [words, n]);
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
			ask: (n: number, question: string) => {
				database.run(
					`INSERT INTO experiment_asks (experiment, n, question, asked)
					 VALUES (?1, (SELECT COALESCE(MAX(n), 0) + 1 FROM experiment_asks WHERE experiment = ?1), ?2, ?3)`,
					[n, question, now()],
				);
			},
			/** The person's answer: every question still open gets it. */
			answer: (n: number, answer: string) => {
				database.run(
					"UPDATE experiment_asks SET answer = ?, answered = ? WHERE experiment = ? AND answer IS NULL",
					[answer, now(), n],
				);
			},
		},
		notes: {
			...reads.notes,
			add: (sampleId: string, words: string): SampleNote => {
				const at = now();
				database.run(
					`INSERT INTO sample_notes (sample_id, n, words, at)
					 VALUES (?1, (SELECT COALESCE(MAX(n), 0) + 1 FROM sample_notes WHERE sample_id = ?1), ?2, ?3)`,
					[sampleId, words, at],
				);
				return reads.notes.of(sampleId).at(-1) as SampleNote;
			},
		},
		noteTypes: {
			...reads.noteTypes,
			/** The notes of a type, as the agent groups them now: a type set again is replaced. */
			set: (experiment: number, name: string, notes: string[]) => {
				database.run(
					"INSERT OR REPLACE INTO note_types (experiment, name, notes, at) VALUES (?, ?, ?, ?)",
					[experiment, name, JSON.stringify(notes), now()],
				);
			},
		},
	};
}
