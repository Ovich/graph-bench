// The project's cases in the records (node-replay#D4): one recorded node input each, under the name an experiment's file
// gave it, which is its graph's. What a case is for is `cases/`'s;
// this is only its rows. JSON kept as text, read back whole.
import type { Database } from "bun:sqlite";
import type { ReplaySeedFile } from "@graph-bench/contracts";

/**
 * A nested case's enclosing graph: its state before the subgraph's node, written first (node-replay#D6); the outermost
 * is the case's `parent`, each level down its `inner`, the last one enclosing the case's own graph.
 */
export interface CaseParent {
	/** The subgraph's node in this graph. */
	node: string;
	values: unknown;
	asNode: string;
	/** The subgraph's own state before its next subgraph's node, when the case runs deeper still. */
	inner?: CaseParent;
}

export interface CaseRecord {
	name: string;
	graph: string;
	node: string;
	/** `""` at the top level, `<parent>:<task id>` one subgraph level down, each level more after a `|`. */
	namespace: string;
	sourceRun: string;
	/** The thread of the run; none when it had none. */
	thread?: string;
	taskId: string;
	step: number;
	/** The state values of the recorded checkpoint whose `next` holds the node. */
	input: unknown;
	/** The node the state is written as. */
	asNode: string;
	parent?: CaseParent;
	configurable: Record<string, unknown>;
	/** The source run's start, ISO. */
	startedAt: string;
	/** The model calls the node made in the recorded run. */
	calls: number;
	added: string;
	/** A whole-graph case's store as its invocation started on it, pinned (store-capture §3a): it outlives its run. */
	seed?: CaseSeed;
	/** A whole graph's case, not its thread's first run: the thread's state as the runs before it left it, its replay's start.
	 * None where nothing recorded it, as of an app that invokes its graph itself. */
	threadBefore?: ThreadBefore;
	/** T14: its pool entry's `group:` tag (a person, a source): the cases of one group count once. */
	group?: string;
	/** T139: its recorded run's recursion limit, every replay of it runs under; none when the run gave none. */
	recursionLimit?: number;
}

export interface ThreadBefore {
	values: unknown;
	/** The node that wrote it last; none where that run is no longer there. */
	asNode?: string;
}

/** A whole-graph case's seed: what its replay's private store holds, and what it covers. */
export type CaseSeed = Omit<ReplaySeedFile, "case">;

interface Row {
	name: string;
	graph_id: string;
	node: string;
	namespace: string;
	source_run: string;
	thread_id: string | null;
	task_id: string;
	step: number;
	input: string;
	as_node: string;
	parent: string | null;
	configurable: string;
	started_at: string;
	calls: number;
	added: string;
	seed: string | null;
	group_tag: string | null;
	recursion_limit: number | null;
	thread_before: string | null;
}

const caseOf = (row: Row): CaseRecord => ({
	name: row.name,
	graph: row.graph_id,
	node: row.node,
	namespace: row.namespace,
	sourceRun: row.source_run,
	...(row.thread_id ? { thread: row.thread_id } : {}),
	taskId: row.task_id,
	step: row.step,
	input: JSON.parse(row.input),
	asNode: row.as_node,
	...(row.parent === null
		? {}
		: { parent: JSON.parse(row.parent) as CaseParent }),
	configurable: JSON.parse(row.configurable) as Record<string, unknown>,
	startedAt: row.started_at,
	calls: row.calls,
	added: row.added,
	...(row.seed === null ? {} : { seed: JSON.parse(row.seed) as CaseSeed }),
	...(row.recursion_limit === null || row.recursion_limit === undefined
		? {}
		: { recursionLimit: row.recursion_limit }),
	...(row.thread_before
		? { threadBefore: JSON.parse(row.thread_before) as ThreadBefore }
		: {}),
	...(row.group_tag ? { group: row.group_tag } : {}),
});

/**
 * The cases of records made when a name was the project's, and an input had one name: keyed by their graph and its step from
 * here on. Run once the tables are there, before what marks their writes.
 */
export function casesKeyedByGraph(
	database: Database,
	casesTable: string,
): void {
	const columns = database
		.query<{ name: string; pk: number }, []>("PRAGMA table_info(cases)")
		.all();
	if (columns.filter(({ pk }) => pk).length > 1) return;
	const kept = columns.map(({ name }) => name).join(", ");
	database.transaction(() => {
		database.run("ALTER TABLE cases RENAME TO cases_by_name");
		database.run(casesTable);
		database.run(
			`INSERT INTO cases (${kept}) SELECT ${kept} FROM cases_by_name ORDER BY rowid`,
		);
		database.run("DROP TABLE cases_by_name");
	})();
}

export function caseReadsOf(database: Database) {
	return {
		cases: {
			/** The case of this name on what an experiment works on: a name is its graph's, its input the step's (runs-page, Cases are named). */
			get: (experiment: number, name: string): CaseRecord | undefined => {
				const row = database
					.query<Row, [number, string]>(
						`SELECT c.* FROM experiments e JOIN cases c ON c.graph_id = json_extract(e.setup, '$.file.read.workOn.graph')
							AND c.node = COALESCE(json_extract(e.setup, '$.file.read.workOn.step'), c.graph_id)
						WHERE e.n = ? AND c.name = ?`,
					)
					.get(experiment, name);
				return row ? caseOf(row) : undefined;
			},
			/** What a graph's case of this name was filled with: a row for each of its steps an experiment worked on. */
			ofGraph: (graph: string, name: string): CaseRecord[] =>
				database
					.query<Row, [string, string]>(
						"SELECT * FROM cases WHERE graph_id = ? AND name = ? ORDER BY added",
					)
					.all(graph, name)
					.map(caseOf),
			/** Oldest first. */
			list: (): CaseRecord[] =>
				database
					.query<Row, []>("SELECT * FROM cases ORDER BY rowid")
					.all()
					.map(caseOf),
		},
	};
}

export function caseWritesOf(database: Database, now: () => string) {
	const reads = caseReadsOf(database);
	return {
		cases: {
			...reads.cases,
			/** A case filled, or filled anew. */
			fill: (made: Omit<CaseRecord, "added">) => {
				// another run fills it on every step of the graph
				database.run(
					"DELETE FROM cases WHERE graph_id = ? AND name = ? AND source_run <> ?",
					[made.graph, made.name, made.sourceRun],
				);
				database.run(
					`INSERT OR REPLACE INTO cases (name, graph_id, node, namespace, source_run, task_id, step, input, as_node, parent,
					 configurable, started_at, calls, added, thread_id, seed, group_tag, recursion_limit, thread_before) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
					[
						made.name,
						made.graph,
						made.node,
						made.namespace,
						made.sourceRun,
						made.taskId,
						made.step,
						JSON.stringify(made.input ?? null),
						made.asNode,
						made.parent ? JSON.stringify(made.parent) : null,
						JSON.stringify(made.configurable),
						made.startedAt,
						made.calls,
						now(),
						made.thread ?? null,
						made.seed ? JSON.stringify(made.seed) : null,
						made.group ?? null,
						made.recursionLimit ?? null,
						made.threadBefore ? JSON.stringify(made.threadBefore) : null,
					],
				);
			},
		},
	};
}
