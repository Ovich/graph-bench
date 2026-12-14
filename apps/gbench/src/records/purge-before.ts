// Purge older than (index slice #1242 §5): the recordings ended before a cutoff, and every row of their runs, deleted
// table by table (§5.3); the labs made from those runs' calls, and the labs built on their variants, with every
// experiment that used them, whole (§5.4). Records knows nothing of `Calls` or files: the purge verb selects here, removes
// the captured calls and lab folders, then deletes here (§5.2).
import type { Database } from "bun:sqlite";
import type { Blocks } from "./blocks";
import { currentRecordingId } from "./recordings-records";

/** A run the purge removes: its records key and the server's run id, the key `Calls.captured.purgeOfRuns` takes. */
export interface RunKey {
	graphId: string;
	name: string;
	runId: string;
}

export interface RecordingsBefore {
	recordingIds: number[];
	runs: RunKey[];
	labs: { name: string; folder: string }[];
}

export interface DeletedRecordings {
	recordings: number;
	runs: number;
	labs: number;
	experiments: number;
}

interface StoredRecordingTime {
	id: number;
	started_at: string;
	ended_at: string | null;
	before: number;
	last_run: string | null;
}

/**
 * §5.1: an ended recording by its end; the "before recordings" row and a crashed one (no end, not the open one) by
 * their last run's start, or their own start with no runs; the open recording never.
 */
function recordingIdsBefore(database: Database, cutoff: Date): number[] {
	const open = currentRecordingId(database);
	const limit = cutoff.toISOString();
	return database
		.query<StoredRecordingTime, []>(
			`SELECT r.id, r.started_at, r.ended_at, r.before,
				(SELECT MAX(started_at) FROM runs WHERE recording = r.id) AS last_run
			FROM recordings r ORDER BY r.id`,
		)
		.all()
		.filter((row) => row.id !== open)
		.filter((row) => {
			const at =
				row.ended_at !== null && row.before === 0
					? row.ended_at
					: (row.last_run ?? row.started_at);
			return at < limit;
		})
		.map((row) => row.id);
}

function runsOf(database: Database, recordingIds: number[]): RunKey[] {
	if (recordingIds.length === 0) return [];
	return database
		.query<{ graph_id: string; name: string; run_id: string }, number[]>(
			`SELECT graph_id, name, run_id FROM runs WHERE recording IN (${recordingIds.map(() => "?").join(",")})`,
		)
		.all(...recordingIds)
		.map((row) => ({
			graphId: row.graph_id,
			name: row.name,
			runId: row.run_id,
		}));
}

const runKey = (graphId: string, name: string) => `${graphId}\u0000${name}`;

/**
 * The run a lab's `call` source names. The parse is `callAddressOf`'s (`lab/lab-addresses.ts`), inlined so records
 * does not depend on the lab module; the graph is the source's own, the run the address's middle segment, after the
 * `gbench://<project>/` prefix `labLinkedBy` strips.
 */
function runOfCallSource(source: {
	address?: string;
	graphId?: string;
}): string | undefined {
	if (typeof source.address !== "string" || typeof source.graphId !== "string")
		return undefined;
	const typed = source.address.replace(/^gbench:\/\/[^/]*\//, "");
	const match = /^([^/]+)\/([^/]+)\/(\d+)(?::(.+))?$/.exec(typed);
	return match?.[2] ? runKey(source.graphId, match[2]) : undefined;
}

/** §5.4: the labs from a purged run's call, then, until none is added, the labs built on one of their variants. */
function labsOf(
	database: Database,
	runs: RunKey[],
): { name: string; folder: string }[] {
	const purged = new Set(runs.map((run) => runKey(run.graphId, run.name)));
	const labs = database
		.query<{ name: string; source: string; folder: string }, []>(
			"SELECT name, source, folder FROM labs",
		)
		.all()
		.map((row) => ({ ...row, source: JSON.parse(row.source) as LabSourceRow }));
	const labOfVariant = new Map(
		database
			.query<{ name: string; lab: string }, []>(
				"SELECT name, lab FROM variants",
			)
			.all()
			.map((row) => [row.name, row.lab]),
	);
	const chosen = new Set<string>();
	for (const lab of labs)
		if (lab.source.from === "call") {
			const run = runOfCallSource(lab.source);
			if (run !== undefined && purged.has(run)) chosen.add(lab.name);
		}
	for (let added = chosen.size > 0; added; ) {
		added = false;
		for (const lab of labs) {
			if (chosen.has(lab.name) || lab.source.from !== "variant") continue;
			const parent = labOfVariant.get(lab.source.variant ?? "");
			if (parent !== undefined && chosen.has(parent)) {
				chosen.add(lab.name);
				added = true;
			}
		}
	}
	return labs
		.filter((lab) => chosen.has(lab.name))
		.map((lab) => ({ name: lab.name, folder: lab.folder }));
}

interface LabSourceRow {
	from: "call" | "variant" | "new" | "request";
	address?: string;
	graphId?: string;
	variant?: string;
}

function selectionOf(
	database: Database,
	recordingIds: number[],
): RecordingsBefore {
	const runs = runsOf(database, recordingIds);
	return { recordingIds, runs, labs: labsOf(database, runs) };
}

/** §5.2 step 1: what a purge older than the cutoff removes; nothing is deleted here. */
export function recordingsBefore(
	database: Database,
	cutoff: Date,
): RecordingsBefore {
	return selectionOf(database, recordingIdsBefore(database, cutoff));
}

/** The tables keyed by a run, deleted by the purged runs' `(graph_id, run_name)` (§5.3). */
const RUN_TABLES = [
	"tasks",
	"checkpoints",
	"checkpoint_states",
	"task_io",
	"calls",
	"custom_events",
];

/**
 * §5.2 step 3 and §5.3: every row of the recordings in one write transaction, taken at once, the state blobs no
 * remaining state references and then the blocks no frame references swept inside it. The caller reclaims the space
 * after the commit. `activity` and `graph_schemas` are kept; `captured_calls` went before, with the files.
 */
export function deleteRecordings(
	database: Database,
	blocks: Blocks,
	recordingIds: number[],
): DeletedRecordings {
	const deleted = () => {
		const { runs, labs } = selectionOf(database, recordingIds);
		database.run(
			"CREATE TEMP TABLE IF NOT EXISTS purge_runs (graph_id TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY (graph_id, name))",
		);
		database.run(
			"CREATE TEMP TABLE IF NOT EXISTS purge_labs (name TEXT PRIMARY KEY)",
		);
		database.run(
			"CREATE TEMP TABLE IF NOT EXISTS purge_variants (name TEXT PRIMARY KEY)",
		);
		database.run(
			"CREATE TEMP TABLE IF NOT EXISTS purge_experiments (id INTEGER PRIMARY KEY)",
		);
		database.run(
			"CREATE TEMP TABLE IF NOT EXISTS purge_recordings (id INTEGER PRIMARY KEY)",
		);
		for (const table of [
			"purge_runs",
			"purge_labs",
			"purge_variants",
			"purge_experiments",
			"purge_recordings",
		])
			database.run(`DELETE FROM temp.${table}`);
		const holdRun = database.query<unknown, [string, string]>(
			"INSERT OR IGNORE INTO temp.purge_runs (graph_id, name) VALUES (?, ?)",
		);
		for (const run of runs) holdRun.run(run.graphId, run.name);
		const holdLab = database.query<unknown, [string]>(
			"INSERT OR IGNORE INTO temp.purge_labs (name) VALUES (?)",
		);
		for (const lab of labs) holdLab.run(lab.name);
		const holdRecording = database.query<unknown, [number]>(
			"INSERT OR IGNORE INTO temp.purge_recordings (id) VALUES (?)",
		);
		for (const id of recordingIds) holdRecording.run(id);
		database.run(
			"INSERT OR IGNORE INTO temp.purge_variants (name) SELECT name FROM variants WHERE lab IN (SELECT name FROM temp.purge_labs)",
		);
		// an experiment that used a purged variant goes whole: its events, verdicts and every try (§5.4)
		database.run(
			`INSERT OR IGNORE INTO temp.purge_experiments (id)
				SELECT experiment FROM tries WHERE experiment IS NOT NULL AND variant IN (SELECT name FROM temp.purge_variants)
				UNION SELECT experiment FROM verdicts WHERE variant IN (SELECT name FROM temp.purge_variants)`,
		);
		const experiments = database
			.query<{ count: number }, []>(
				"SELECT COUNT(*) AS count FROM temp.purge_experiments",
			)
			.get()?.count;
		for (const table of RUN_TABLES)
			database.run(
				`DELETE FROM ${table} WHERE (graph_id, run_name) IN (SELECT graph_id, name FROM temp.purge_runs)`,
			);
		// grades#1252: a purged run's and its calls' grades; a deleted try's, captured before the tries go
		database.run(
			"DELETE FROM grades WHERE kind != 'try' AND (graph_id, run_name) IN (SELECT graph_id, name FROM temp.purge_runs)",
		);
		database.run(
			`DELETE FROM grades WHERE kind = 'try' AND (variant, n) IN (SELECT variant, n FROM tries WHERE kind = 'try'
				AND (variant IN (SELECT name FROM temp.purge_variants) OR experiment IN (SELECT id FROM temp.purge_experiments)))`,
		);
		const runsDeleted = database.run(
			"DELETE FROM runs WHERE (graph_id, name) IN (SELECT graph_id, name FROM temp.purge_runs)",
		).changes;
		const recordingsDeleted = database.run(
			"DELETE FROM recordings WHERE id IN (SELECT id FROM temp.purge_recordings)",
		).changes;
		database.run(
			`DELETE FROM tries WHERE variant IN (SELECT name FROM temp.purge_variants)
				OR experiment IN (SELECT id FROM temp.purge_experiments)`,
		);
		database.run(
			"DELETE FROM reads WHERE variant IN (SELECT name FROM temp.purge_variants)",
		);
		database.run(
			`DELETE FROM verdicts WHERE variant IN (SELECT name FROM temp.purge_variants)
				OR experiment IN (SELECT id FROM temp.purge_experiments)`,
		);
		database.run(
			"DELETE FROM experiment_events WHERE experiment IN (SELECT id FROM temp.purge_experiments)",
		);
		database.run(
			`DELETE FROM comparison_pairs WHERE comparison IN (SELECT id FROM comparisons
				WHERE experiment IN (SELECT id FROM temp.purge_experiments))`,
		);
		for (const table of ["comparisons", "experiment_versions"])
			database.run(
				`DELETE FROM ${table} WHERE experiment IN (SELECT id FROM temp.purge_experiments)`,
			);
		database.run(
			"DELETE FROM experiments WHERE id IN (SELECT id FROM temp.purge_experiments)",
		);
		database.run(
			"DELETE FROM variants WHERE name IN (SELECT name FROM temp.purge_variants)",
		);
		const labsDeleted = database.run(
			"DELETE FROM labs WHERE name IN (SELECT name FROM temp.purge_labs)",
		).changes;
		sweepStateBlobs(database);
		// the blocks sweep reads `state_blobs`, so it runs after their sweep
		blocks.sweep();
		return {
			recordings: recordingsDeleted,
			runs: runsDeleted,
			labs: labsDeleted,
			experiments: experiments ?? 0,
		};
	};
	return database.inTransaction
		? deleted()
		: database.transaction(deleted).immediate();
}

/**
 * The state blobs no remaining checkpoint state or task input/result references: those columns hold `{channel: hash}`
 * (a non-object value under `__whole__`), so every value of each object is a held hash.
 */
function sweepStateBlobs(database: Database): number {
	database.run(
		"CREATE TEMP TABLE IF NOT EXISTS held_state_blobs (hash TEXT PRIMARY KEY)",
	);
	database.run("DELETE FROM temp.held_state_blobs");
	database.run(
		`INSERT OR IGNORE INTO temp.held_state_blobs (hash)
			SELECT j.value FROM checkpoint_states, json_each(checkpoint_states.channels) AS j WHERE j.type = 'text'
			UNION SELECT j.value FROM task_io, json_each(task_io.input) AS j WHERE task_io.input IS NOT NULL AND j.type = 'text'
			UNION SELECT j.value FROM task_io, json_each(task_io.result) AS j WHERE task_io.result IS NOT NULL AND j.type = 'text'`,
	);
	const removed = database.run(
		"DELETE FROM state_blobs WHERE hash NOT IN (SELECT hash FROM temp.held_state_blobs)",
	).changes;
	database.run("DELETE FROM temp.held_state_blobs");
	return removed;
}
