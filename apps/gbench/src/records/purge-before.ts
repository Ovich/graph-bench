// Purge older than (index slice #1242 §5): the runs that ended before a cutoff, each by its own age, and every row of
// theirs, deleted table by table (§5.3); the labs made from those runs' calls, and the labs built on their variants
// (§5.4). A run that fills a case stays, whatever its age: an experiment's versions ran on it (runs-page, Cases are named).
// A run goes with those it called and the one that called it, or stays with them: none is ever left in part.
// Records knows nothing of `Calls` or files: the purge verb selects here, removes the captured calls and lab folders, then
// deletes here (§5.2).
import type { Database } from "bun:sqlite";
import type { Blocks } from "./blocks";
import { countForgotten } from "./forgotten";
import { OUTERMOST_RUN } from "./runs-kept-for-cases";

/** A run the purge removes: its records key and the server's run id, the key `Calls.captured.purgeOfRuns` takes. */
export interface RunKey {
	graphId: string;
	name: string;
	runId: string;
}

export interface RunsBefore {
	runs: RunKey[];
	labs: { name: string; folder: string }[];
	/** The runs as old as those that stay, and how many of them fill a case: the others are called by a run that stays, or
	 * call one. */
	kept: { runs: number; fillingCases: number };
}

export interface DeletedRuns {
	runs: number;
	labs: number;
}

const runKey = (graphId: string, name: string) => `${graphId}\u0000${name}`;

/**
 * The run a lab's `call` source names. The parse is `callAddressOf`'s (`lab/reading/lab-addresses.ts`), inlined so records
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
	from: "call" | "variant" | "new" | "request" | "replay";
	address?: string;
	graphId?: string;
	variant?: string;
}

/** §5.2 step 1: what a purge older than the cutoff removes; nothing is deleted here. */
export function runsBefore(database: Database, cutoff: Date): RunsBefore {
	const every = database
		.query<
			RunKey & { outermost: string; isOld: number; fills: number },
			[string]
		>(
			`SELECT graph_id AS graphId, name, run_id AS runId,
				${OUTERMOST_RUN} AS outermost,
				COALESCE(ended_at, started_at) < ? AND status NOT IN ('pending', 'running') AS isOld,
				EXISTS (SELECT 1 FROM cases WHERE cases.graph_id = runs.graph_id AND source_run = runs.name) AS fills
			FROM runs`,
		)
		.all(cutoff.toISOString());
	const old = every.filter(({ isOld }) => isOld);
	const staying = new Set(
		every
			.filter(({ isOld, fills }) => !isOld || fills)
			.map(({ outermost }) => outermost),
	);
	const kept = old.filter(({ outermost }) => staying.has(outermost));
	const runs = old
		.filter(({ outermost }) => !staying.has(outermost))
		.map(({ graphId, name, runId }) => ({ graphId, name, runId }));
	return {
		runs,
		labs: labsOf(database, runs),
		kept: {
			runs: kept.length,
			fillingCases: kept.filter(({ fills }) => fills).length,
		},
	};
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
 * §5.2 step 3 and §5.3: every row of these runs and of their labs in one write transaction, taken at once, the state blobs no
 * remaining state references and then the blocks no frame references swept inside it. The caller reclaims the space
 * after the commit. `activity` and `graph_schemas` are kept; `captured_calls` went before, with the files.
 */
export function deleteRuns(
	database: Database,
	blocks: Blocks,
	runs: RunKey[],
): DeletedRuns {
	const deleted = () => {
		const labs = labsOf(database, runs);
		database.run(
			"CREATE TEMP TABLE IF NOT EXISTS purge_runs (graph_id TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY (graph_id, name))",
		);
		database.run(
			"CREATE TEMP TABLE IF NOT EXISTS purge_labs (name TEXT PRIMARY KEY)",
		);
		database.run(
			"CREATE TEMP TABLE IF NOT EXISTS purge_variants (name TEXT PRIMARY KEY)",
		);
		for (const table of ["purge_runs", "purge_labs", "purge_variants"])
			database.run(`DELETE FROM temp.${table}`);
		const holdRun = database.query<unknown, [string, string]>(
			"INSERT OR IGNORE INTO temp.purge_runs (graph_id, name) VALUES (?, ?)",
		);
		for (const run of runs) holdRun.run(run.graphId, run.name);
		const holdLab = database.query<unknown, [string]>(
			"INSERT OR IGNORE INTO temp.purge_labs (name) VALUES (?)",
		);
		for (const lab of labs) holdLab.run(lab.name);
		database.run(
			"INSERT OR IGNORE INTO temp.purge_variants (name) SELECT name FROM variants WHERE lab IN (SELECT name FROM temp.purge_labs)",
		);
		for (const table of RUN_TABLES)
			database.run(
				`DELETE FROM ${table} WHERE (graph_id, run_name) IN (SELECT graph_id, name FROM temp.purge_runs)`,
			);
		const runsDeleted = database.run(
			"DELETE FROM runs WHERE (graph_id, name) IN (SELECT graph_id, name FROM temp.purge_runs)",
		).changes;
		database.run(
			"DELETE FROM tries WHERE variant IN (SELECT name FROM temp.purge_variants)",
		);
		database.run(
			"DELETE FROM reads WHERE variant IN (SELECT name FROM temp.purge_variants)",
		);
		database.run(
			"DELETE FROM variants WHERE name IN (SELECT name FROM temp.purge_variants)",
		);
		const labsDeleted = database.run(
			"DELETE FROM labs WHERE name IN (SELECT name FROM temp.purge_labs)",
		).changes;
		database.run(
			"UPDATE labs SET beside = NULL WHERE beside IN (SELECT name FROM temp.purge_labs)",
		);
		sweepStateBlobs(database);
		// the blocks sweep reads `state_blobs`, so it runs after their sweep
		blocks.sweep();
		if (runsDeleted) countForgotten(database);
		return {
			runs: runsDeleted,
			labs: labsDeleted,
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
