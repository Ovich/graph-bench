// The project's cases in the records (node-replay#D4): one recorded node input each. What a case is for is `cases/`'s;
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
	/** The conversation the run was a turn of; none when it had none. */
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
	/** T14: its pool entry's `group:` tag (a person, a source): the cases of one group count once, and are held back whole. */
	group?: string;
	/** T139: its recorded run's recursion limit, every replay of it runs under; none when the run gave none. */
	recursionLimit?: number;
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
	...(row.group_tag ? { group: row.group_tag } : {}),
});

export function caseReadsOf(database: Database) {
	return {
		cases: {
			get: (name: string): CaseRecord | undefined => {
				const row = database
					.query<Row, [string]>("SELECT * FROM cases WHERE name = ?")
					.get(name);
				return row ? caseOf(row) : undefined;
			},
			/** The case of one recorded task, when it was made already. */
			ofTask: (
				graph: string,
				sourceRun: string,
				taskId: string,
			): CaseRecord | undefined => {
				const row = database
					.query<Row, [string, string, string]>(
						"SELECT * FROM cases WHERE graph_id = ? AND source_run = ? AND task_id = ?",
					)
					.get(graph, sourceRun, taskId);
				return row ? caseOf(row) : undefined;
			},
			/** Every case there is, by its name and where it comes from, nothing of it parsed. */
			names: (): {
				name: string;
				graph: string;
				sourceRun: string;
				taskId: string;
			}[] =>
				database
					.query<
						{ name: string; graph: string; sourceRun: string; taskId: string },
						[]
					>(
						"SELECT name, graph_id AS graph, source_run AS sourceRun, task_id AS taskId FROM cases",
					)
					.all(),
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
			add: (made: Omit<CaseRecord, "added">) => {
				database.run(
					`INSERT INTO cases (name, graph_id, node, namespace, source_run, task_id, step, input, as_node, parent,
					 configurable, started_at, calls, added, thread_id, seed, group_tag, recursion_limit) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
					],
				);
			},
		},
	};
}
