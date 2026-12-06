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

const isChannels = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

export function stateSourceOf(context: { records: Records }): StateSource {
	const { records } = context;
	return {
		checkpoints: (run) =>
			records.state.checkpointsOf(run).map(
				(row): CheckpointState => ({
					checkpointId: row.checkpointId,
					parentId: row.parentId ?? null,
					namespace: row.namespace,
					step: row.step,
					source: row.source ?? null,
					next: row.next,
					values: isChannels(row.values) ? row.values : null,
				}),
			),
		tasks: (run) =>
			records.state.tasksOf(run).map(
				(row): TaskState => ({
					taskId: row.taskId,
					namespace: row.namespace,
					node: row.node,
					step: row.step,
					input: row.input ?? null,
					result: isChannels(row.result) ? row.result : null,
				}),
			),
		schemas: (graphId): GraphSchemas | undefined => {
			const held = records.state.schemasOf(graphId);
			return held
				? {
						state_schema: held.stateSchema,
						input_schema: held.inputSchema,
						output_schema: held.outputSchema,
					}
				: undefined;
		},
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
						readShare: cost.calls ? cost.readShare : null,
					};
				}),
		modelCallSteps: (run) =>
			records.calls
				.of(run)
				.filter((call) => call.kind === "model")
				.map((call) => ({ node: call.node, step: call.step })),
		threadOf: (run) => {
			const row = records.runs.get(run);
			return row ? { graphId: row.graphId, threadId: row.threadId } : undefined;
		},
	};
}
