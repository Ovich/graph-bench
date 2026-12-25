// The records as `StateSource` (graph-bench-state#D1, #D17): the tables runs/ and discovery/ write, read only.
import { Cost } from "../cost";
import {
	isSameChannel,
	type Records,
	type RecordsReader,
	SEEDED_STARTED_BY,
} from "../records";
import type {
	CheckpointState,
	GraphSchemas,
	StateSource,
	TaskState,
} from "./state-source";

const isChannels = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * One reading per key for the source's life: a view reads a run's checkpoints from several readings (steps, changes,
 * ranking, the turn before), each a parse of every state on the thread. A source lives for one answer, so it never
 * holds a reading past the records' next write.
 */
function readOnce<Key, Value>(
	keyOf: (key: Key) => string,
	read: (key: Key) => Value,
): (key: Key) => Value {
	const held = new Map<string, Value>();
	return (key) => {
		const name = keyOf(key);
		if (!held.has(name)) held.set(name, read(key));
		return held.get(name) as Value;
	};
}

const runKey = (run: { graphId: string; name: string }) =>
	`${run.graphId}/${run.name}`;

const threadKey = (thread: { graphId: string; threadId: string }) =>
	`${thread.graphId}/${thread.threadId}`;

/** One run's state alone: its thread's runs are its turns, what they were given and what they cost not read. */
export function runStateSourceOf(context: {
	records: RecordsReader;
}): StateSource {
	const { records } = context;
	// a run begins with what its thread's run before ended with: each value read once
	const held = new Map<string, unknown>();
	return {
		isSameChannel,
		checkpoints: readOnce(runKey, (run) =>
			records.state.checkpointsOf(run, true, held).map(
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
		),
		tasks: readOnce(runKey, (run) =>
			records.state.tasksOf(run, true, held).map(
				(row): TaskState => ({
					taskId: row.taskId,
					namespace: row.namespace,
					node: row.node,
					step: row.step,
					input: row.input ?? null,
					result: isChannels(row.result) ? row.result : null,
				}),
			),
		),
		schemas: readOnce(String, (graphId: string): GraphSchemas | undefined => {
			const held = records.state.schemasOf(graphId);
			return held
				? {
						state_schema: held.stateSchema,
						input_schema: held.inputSchema,
						output_schema: held.outputSchema,
					}
				: undefined;
		}),
		runsOfThread: readOnce(threadKey, (thread) =>
			records.runs.factsOfThread(thread).map((run) => ({
				...run,
				calls: 0,
				tokens: null,
				costUsd: null,
			})),
		),
		modelCallSteps: readOnce(runKey, (run) =>
			records.calls
				.of(run)
				.filter((call) => call.kind === "model")
				.map((call) => ({ node: call.node, step: call.step })),
		),
		threadOf: (run) => {
			const row = records.runs.factsOf(run);
			return row ? { graphId: row.graphId, threadId: row.threadId } : undefined;
		},
	};
}

export const stateSourceOf = (context: { records: Records }): StateSource => ({
	...runStateSourceOf(context),
	runsOfThread: readOnce(threadKey, (thread) =>
		context.records.runs
			.ofThread(thread)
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
					...(run.startedBy === SEEDED_STARTED_BY
						? { isSeeded: true as const }
						: {}),
					input: run.input,
					calls: cost.calls,
					tokens: cost.calls ? cost.input + cost.output : null,
					costUsd: cost.cost,
					readShare: cost.calls ? cost.readShare : null,
				};
			}),
	),
});
