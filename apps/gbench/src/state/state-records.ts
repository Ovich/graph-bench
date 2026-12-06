// The records as `StateSource` (graph-bench-state#D1, #D17): the tables runs/ and discovery/ write, read only.
import { Cost } from "../cost";
import type { Records } from "../records";
import { RUNS_SCAN_MAX } from "./consts";
import type {
	CheckpointState,
	GraphSchemas,
	StateSource,
	TaskState,
} from "./state-source";

/** What a checkpoint and a task row hold of the state (graph-bench-state#D1); absent on runs recorded before it. */
interface StateFields {
	source?: string | null;
	next?: string[];
	values?: Record<string, unknown> | null;
	input?: unknown;
	result?: Record<string, unknown> | null;
}

interface SchemaRecords {
	schemas?: { get(graphId: string): GraphSchemas | undefined };
}

export function stateSourceOf(context: { records: Records }): StateSource {
	const { records } = context;
	return {
		checkpoints: (run) =>
			records.checkpoints.list(run).map((row): CheckpointState => {
				const state = row as typeof row & StateFields;
				return {
					checkpointId: row.checkpointId,
					parentId: row.parentId ?? null,
					namespace: row.namespace,
					step: row.step,
					source: state.source ?? null,
					next: state.next ?? [],
					values: state.values ?? null,
				};
			}),
		tasks: (run) =>
			records.tasks.list(run).map((row): TaskState => {
				const state = row as typeof row & StateFields;
				return {
					taskId: row.taskId,
					namespace: row.namespace,
					node: row.node,
					step: row.step,
					input: state.input ?? null,
					result: state.result ?? null,
				};
			}),
		schemas: (graphId) =>
			(records as Records & SchemaRecords).schemas?.get(graphId),
		runsOfThread: (thread) =>
			records.runs
				.list({ graphId: thread.graphId, limit: RUNS_SCAN_MAX })
				.filter((run) => run.threadId === thread.threadId)
				.sort((left, right) => left.startedAt.localeCompare(right.startedAt))
				.map((run) => {
					const cost = Cost.ofRun(context, run);
					return {
						graphId: run.graphId,
						name: run.name,
						threadId: run.threadId,
						status: run.status,
						startedAt: run.startedAt,
						...(run.endedAt ? { endedAt: run.endedAt } : {}),
						input: run.input,
						calls: cost.calls,
						tokens: cost.calls ? cost.input + cost.output : null,
						costUsd: cost.cost,
					};
				}),
		threadOf: (run) => {
			const row = records.runs.get(run);
			return row ? { graphId: row.graphId, threadId: row.threadId } : undefined;
		},
	};
}
