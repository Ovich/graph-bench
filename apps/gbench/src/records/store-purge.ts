// The store capture's rows under purge and retention (T95): an invocation's entry goes with its whole root call (its
// snapshots make the root's seed), with its store calls, snapshots and outside reads; then the items no snapshot left
// holds. A root a kept case or an experiment's sample needs stays, said with who needs it. Records knows nothing of the
// capture files: `calls/capture-purge.ts` takes the entries and items gone and drops their lines.
import type { Database } from "bun:sqlite";

/** Which roots a purge takes: some runs' (and a graph's), every one, an experiment's own replays, or retention's. */
export type StorePurgeScope =
	| { runIds: string[]; graphId?: string }
	| { every: true }
	| { experiment: number }
	/** Retention: the roots started before the ISO cutoff with no run row in their tree (FORMAT.md, Retention). */
	| { startedBefore: string };

export interface StorePurge {
	/** The entries deleted, ids: their lines go from the capture files too. */
	entries: string[];
	/** The item hashes no snapshot holds any more, deleted. */
	items: string[];
	/** The entries of the purge's roots kept because a case or a sample needs them, and who needs them. */
	kept: { entries: number; neededBy: string[] };
}

const STORE_ROW_TABLES = ["store_ops", "snapshots", "outside_reads"];

function rootsOf(database: Database, scope: StorePurgeScope): string[] {
	const roots = (sql: string, ...values: (string | number)[]) =>
		database
			.query<{ root: string }, (string | number)[]>(sql)
			.all(...values)
			.map((row) => row.root);
	if ("every" in scope) return roots("SELECT DISTINCT root FROM entries");
	if ("experiment" in scope)
		// a replay another experiment holds too is kept by `neededRoots`, and said
		return roots(
			"SELECT DISTINCT root FROM entries WHERE replay LIKE ?",
			`exp:${scope.experiment}/%`,
		);
	if ("startedBefore" in scope)
		return roots(
			`SELECT DISTINCT e.root FROM entries e WHERE e.entry = e.root AND e.started_at < ?
				AND NOT EXISTS (SELECT 1 FROM entries t JOIN runs r ON r.run_id = t.run_id WHERE t.root = e.root)`,
			scope.startedBefore,
		);
	const { runIds, graphId } = scope;
	return [
		...new Set([
			...runIds.flatMap((runId) =>
				roots("SELECT root FROM entries WHERE run_id = ?", runId),
			),
			...(graphId === undefined
				? []
				: roots("SELECT root FROM entries WHERE graph_id = ?", graphId)),
		]),
	];
}

/**
 * The roots a kept case started from (a whole-graph case's task is its entry; any case's run) and those an experiment's
 * sample replayed, each with who needs it. `exceptExperiment`'s own samples need nothing: it is the one going.
 */
function neededRoots(
	database: Database,
	exceptExperiment: number | undefined,
): Map<string, Set<string>> {
	const needed = new Map<string, Set<string>>();
	const rows = database
		.query<{ root: string; by: string }, [number]>(
			`SELECT e.root, 'case ' || c.name AS by FROM cases c JOIN entries e ON e.entry = c.task_id
			UNION SELECT e.root, 'case ' || c.name FROM cases c
				JOIN runs r ON r.graph_id = c.graph_id AND r.name = c.source_run JOIN entries e ON e.run_id = r.run_id
			UNION SELECT e.root, 'exp:' || s.experiment FROM experiment_samples s JOIN entries e ON e.replay = s.sample_id
				WHERE s.experiment <> ?`,
		)
		.all(exceptExperiment ?? -1);
	for (const { root, by } of rows)
		needed.set(root, (needed.get(root) ?? new Set()).add(by));
	return needed;
}

/**
 * Deletes the store rows of the scope's roots but those a case or a sample needs, then the items no snapshot holds and
 * no running process may name again (`itemsInUse`: the hook writes an item line once per process). One transaction.
 */
export function purgeStore(
	database: Database,
	scope: StorePurgeScope,
	itemsInUse: ReadonlySet<string> = new Set(),
): StorePurge {
	const purge = (): StorePurge => {
		const needed = neededRoots(
			database,
			"experiment" in scope ? scope.experiment : undefined,
		);
		const roots = rootsOf(database, scope);
		const going = roots.filter((root) => !needed.has(root));
		const keptRoots = roots.filter((root) => needed.has(root));
		const entriesOf = (of: string[]) =>
			of.flatMap((root) =>
				database
					.query<{ entry: string }, [string]>(
						"SELECT entry FROM entries WHERE root = ?",
					)
					.all(root)
					.map((row) => row.entry),
			);
		const entries = entriesOf(going);
		database.run(
			"CREATE TEMP TABLE IF NOT EXISTS purge_store_entries (entry TEXT PRIMARY KEY)",
		);
		database.run("DELETE FROM temp.purge_store_entries");
		const hold = database.query<unknown, [string]>(
			"INSERT OR IGNORE INTO temp.purge_store_entries (entry) VALUES (?)",
		);
		for (const entry of entries) hold.run(entry);
		for (const table of STORE_ROW_TABLES)
			database.run(
				`DELETE FROM ${table} WHERE entry IN (SELECT entry FROM temp.purge_store_entries)`,
			);
		database.run(
			"DELETE FROM entries WHERE entry IN (SELECT entry FROM temp.purge_store_entries)",
		);
		database.run("DELETE FROM temp.purge_store_entries");
		const items = database
			.query<{ hash: string }, []>(
				`SELECT hash FROM items WHERE hash NOT IN
					(SELECT j.value FROM snapshots, json_each(snapshots.items) AS j WHERE j.type = 'text')`,
			)
			.all()
			.map((row) => row.hash)
			.filter((hash) => !itemsInUse.has(hash));
		const drop = database.query<unknown, [string]>(
			"DELETE FROM items WHERE hash = ?",
		);
		for (const hash of items) drop.run(hash);
		return {
			entries,
			items,
			kept: {
				entries: entriesOf(keptRoots).length,
				neededBy: [
					...new Set(
						keptRoots.flatMap((root) => [...(needed.get(root) ?? [])]),
					),
				].sort(),
			},
		};
	};
	return database.inTransaction
		? purge()
		: database.transaction(purge).immediate();
}
