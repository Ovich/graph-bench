// The project's experiments in the records (node-replay §3 experiment/): what each is made of, the samples its rounds
// hold (replayed under it, or reused), the person's answers, and notes on samples. What they mean is `experiment/`'s.
import type { Database } from "bun:sqlite";
import type {
	ExperimentFile,
	ExperimentPhase,
	Rubric,
} from "@graph-bench/contracts";
import { countForgotten } from "./forgotten";

/** What one line asked of a version: these cases, each brought to so many replays in all. */
export interface Wave {
	/** ISO, when the line was typed. */
	at: string;
	cases: string[];
	replays: number;
	/** Named one by one, not counted from the list. */
	picked?: true;
}

/** What is asked of one version. */
export interface AskedOfVersion {
	/** What it is judged against: another version, or the original when none is named. */
	against?: string;
	waves: Wave[];
	/** What it is confirmed on: cases no version had run on. */
	confirm?: Wave[];
}

interface StartedOver {
	/** By case, the number of its last replay set aside. */
	replays: Record<string, number>;
	/** The last comparison set aside. */
	comparison: number;
}

/** What an experiment is made of: its file as last taken, and what it holds. */
export interface ExperimentSetup {
	/** Where its file is, and what it said when it was last taken. */
	file: { path: string; read: ExperimentFile };
	/** Version names, the original first. */
	versions: string[];
	/** Once one was stopped (`try --stop`): every version that ever had a number here, in order. A number names one version for good. */
	numbered?: string[];
	/** Those stopped, counted in nothing, each with what was asked of it: shown apart, and taken up again as it was. */
	stopped?: Record<string, AskedOfVersion>;
	/** What was set aside before any version was tried: the comparisons on a rubric reworked since, and, reset (`try original --reset`), the original's replays. They count in nothing but what was spent. */
	startedOver?: StartedOver;
	/** What was asked of each version: the cases it has are those. The original aside, which runs on the cases of whatever is judged against it. */
	asked?: Record<string, AskedOfVersion>;
	/** The commit the original was when it started: what it is measured from, whatever was pinned since. */
	original: string;
	/** The questions in force; from their first change on, every set that held, it last. */
	rubric: Rubric;
	rubrics?: Rubric[];
	/** Where it is the only open one, when opened beside another (`start --beside`); the project's own place otherwise. */
	place?: string;
	/** ISO, by the records' clock: when each line that sent replays began; a stage done over several says so (V8-8). */
	replayLinesBegan?: string[];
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

/** The id a replay of experiment `n` is kept by: `exp:<n>/<case>/<version>/<k>` (the page's foot shows it so). */
export const replayIdOf = (
	n: number,
	{ caseName, version, k }: Omit<HeldSample, "sampleId">,
): string => `exp:${n}/${caseName}/${version}/${k}`;

/** The address `show` reads a replay held by experiment `n` by: `exp:<n>/<version>/<case>/<k>`, whoever made it. */
export const replayAddressOf = (
	n: number,
	{ caseName, version, k }: Omit<HeldSample, "sampleId">,
): string => `exp:${n}/${version}/${caseName}/${k}`;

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

/** The names an experiment's file lists, in its order; none where the records are older than lists and were not brought up. */
export function listedIn({
	cases,
}: Pick<ExperimentFile, "cases">): string[] | undefined {
	// `cases: { from: … }`: what a reader finds in the records of a project not opened since
	const { from } = cases as { from?: unknown };
	return typeof from === "string" || Array.isArray(from)
		? undefined
		: Object.keys(cases);
}

/** Whether a case counts in an experiment: its line stands in the file. One taken out keeps what it has, counted nowhere. */
export function isListedIn(
	read: Pick<ExperimentFile, "cases">,
): (name: string) => boolean {
	const names = listedIn(read);
	const listed = new Set(names);
	return (name) => !names || listed.has(name);
}

/** The same, of an experiment by its number. */
export function isListedOf(
	database: Database,
	n: number,
): (name: string) => boolean {
	const row = database
		.query<{ cases: string }, [number]>(
			"SELECT json_extract(setup, '$.file.read.cases') AS cases FROM experiments WHERE n = ?",
		)
		.get(n);
	return row
		? isListedIn({ cases: JSON.parse(row.cases ?? "{}") })
		: () => true;
}

/** Where an experiment's original was last started over; none where it never was. */
export function startedOverOf(
	database: Database,
	n: number,
): StartedOver | undefined {
	const row = database
		.query<{ over: string | null }, [number]>(
			"SELECT json_extract(setup, '$.startedOver') AS over FROM experiments WHERE n = ?",
		)
		.get(n);
	return row?.over ? (JSON.parse(row.over) as StartedOver) : undefined;
}

/**
 * The experiments made while a graph's runs were its cases (`cases: { from: … }`), each given its list, once: the cases a
 * version was asked to run on or ran on, under the names they had, in the order they were recorded.
 */
export function casesListedOnce(database: Database): void {
	const older = database
		.query<{ n: number; setup: string }, []>(
			"SELECT n, setup FROM experiments WHERE json_type(setup, '$.file.read.cases.from') IN ('text', 'array')",
		)
		.all();
	if (!older.length) return;
	database.transaction(() => {
		for (const { n, setup: text } of older) {
			const setup = JSON.parse(text) as ExperimentSetup;
			const ran = database
				.query<{ name: string }, [number]>(
					"SELECT DISTINCT case_name AS name FROM experiment_samples WHERE experiment = ?",
				)
				.all(n)
				.map(({ name }) => name);
			const asked = Object.values(setup.asked ?? {}).flatMap(
				({ waves, confirm = [] }) =>
					[...waves, ...confirm].flatMap(({ cases }) => cases),
			);
			const { graph, step = graph } = setup.file.read.workOn;
			const cases = [...new Set([...ran, ...asked])]
				.flatMap((name) => {
					const its = database
						.query<
							{ run: string; startedAt: string },
							[string, string, string]
						>(
							"SELECT source_run AS run, started_at AS startedAt FROM cases WHERE graph_id = ? AND node = ? AND name = ?",
						)
						.get(graph, step, name);
					return its ? [{ name, ...its }] : [];
				})
				.sort((one, other) => one.startedAt.localeCompare(other.startedAt));
			setup.file.read.cases = Object.fromEntries(
				cases.map(({ name, run }) => [name, { run: `${graph}/${run}` }]),
			);
			database.run("UPDATE experiments SET setup = ? WHERE n = ?", [
				JSON.stringify(setup),
				n,
			]);
		}
	})();
}

const heldOf = (row: HeldRow): HeldSample => ({
	caseName: row.case_name,
	version: row.version,
	k: row.k,
	sampleId: row.sample_id,
});

/** An experiment's place, as SQL reads it. */
const PLACE = "COALESCE(json_extract(setup, '$.place'), '')";

export function experimentReadsOf(database: Database) {
	/** The newest that is so, in this place; in any when none is said. */
	const newest = (
		isSo: string,
		place: string | undefined,
	): ExperimentRecord | undefined => {
		const row = database
			.query<Row, [string | null]>(
				`SELECT * FROM experiments WHERE ${isSo} AND ${PLACE} = COALESCE(?, ${PLACE}) ORDER BY n DESC LIMIT 1`,
			)
			.get(place ?? null);
		return row ? experimentOf(row) : undefined;
	};
	/** The one that runs, when any: one at a time in a place. */
	const running = (place?: string): ExperimentRecord | undefined =>
		newest("state = 'running'", place);
	const heldEver = (n: number): HeldSample[] =>
		database
			.query<HeldRow, [number]>(
				"SELECT case_name, version, k, sample_id FROM experiment_samples WHERE experiment = ? ORDER BY case_name, version, k",
			)
			.all(n)
			.map(heldOf);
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
			running,
			/** The one that runs, else the newest. */
			current: (place?: string): ExperimentRecord | undefined =>
				running(place) ?? newest("n > 0", place),
			/** Those open, newest first: one, or several each in its own place. */
			open: (): ExperimentRecord[] =>
				database
					.query<Row, []>(
						"SELECT * FROM experiments WHERE state = 'running' ORDER BY n DESC",
					)
					.all()
					.map(experimentOf),
			/** Every place an experiment was opened in, the project's own first. */
			places: (): string[] => [
				...new Set([
					"",
					...database
						.query<{ place: string }, []>(
							`SELECT DISTINCT ${PLACE} AS place FROM experiments`,
						)
						.all()
						.map(({ place }) => place),
				]),
			],
			/** The samples its rounds hold of the cases on its list, by case, version and k; those from before it was started over aside. */
			held: (n: number): HeldSample[] => {
				const isListed = isListedOf(database, n);
				const { replays: before = {} } = startedOverOf(database, n) ?? {};
				// it is started over with the original alone: a number up to there is one of its own, or of a version stopped
				return heldEver(n).filter(
					({ caseName, k }) =>
						isListed(caseName) && k > (before[caseName] ?? 0),
				);
			},
			/** Those of a case taken out of the list, and from before it was started over, too: what was paid, and the numbers its replays took. */
			heldEver,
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
			database.run(
				"DELETE FROM sample_calls WHERE sample_id IN (SELECT id FROM temp.purge_samples)",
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
			countForgotten(database);
			return { samples, comparisons };
		})
		.immediate();
}
