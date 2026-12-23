// The State tool's view (graph-bench-state#D11, US10): the run's thread, each run's steps, the declared channels and
// the run's mismatches, built from the same readings `show` answers from (`StateReading`), never a second reading.
import type {
	RunChannelChange,
	RunStateHead,
	RunStateView,
	StateViewChange,
	StateViewRun,
	StateViewStep,
} from "@graph-bench/contracts";
import { runAddress, threadAddress } from "./state-answers";
import { StateReading, type StateStep } from "./state-reading";
import type { RunOnThread, RunRef, StateSource } from "./state-source";

type ReadStep = StateStep;

function viewStepOf(run: RunRef, step: ReadStep): StateViewStep {
	return {
		address: `${runAddress(run)}/${step.stepRef}`,
		step: step.checkpoint.step,
		rootStep: step.rootStep,
		namespace: step.checkpoint.namespace,
		source: step.checkpoint.source,
		nodes: step.nodes,
		next: step.checkpoint.next,
		checkpointId: step.checkpoint.checkpointId,
		tasks: step.tasks.map((task) => ({
			taskId: task.taskId,
			node: task.node,
			wrote: Object.keys(task.result ?? {}),
		})),
		changes: step.changes.map(({ appended: _appended, ...change }) => ({
			...change,
			step: step.checkpoint.step,
		})),
	};
}

/** What a run changed, over its root steps: each channel's value before the run, after it, and its last writer. */
function runChangesOf(steps: ReadStep[]): StateViewChange[] {
	const byChannel = new Map<string, StateViewChange>();
	for (const step of steps.filter((each) => !each.checkpoint.namespace))
		for (const { appended: _appended, ...change } of step.changes) {
			const held = byChannel.get(change.channel);
			const written = { ...change, step: step.checkpoint.step };
			byChannel.set(
				change.channel,
				held ? { ...written, old: held.old } : written,
			);
		}
	return [...byChannel.values()];
}

function viewRunOf(
	source: StateSource,
	run: RunOnThread & { turn: number; changes: RunChannelChange[] },
): StateViewRun {
	const steps = StateReading.steps(source, run);
	const ranked = StateReading.ranked(source, run);
	return {
		address: runAddress(run),
		run: run.name,
		turn: run.turn,
		status: run.status,
		startedAt: run.startedAt,
		input: run.input ?? null,
		calls: run.calls,
		costUsd: run.costUsd,
		readShare: run.readShare ?? null,
		ms: run.endedAt
			? Math.max(0, Date.parse(run.endedAt) - Date.parse(run.startedAt))
			: null,
		steps: steps.map((step) => viewStepOf(run, step)),
		// graph-bench-field-fixes#D6: the run block's change list carries the `--state` summary's counts
		changes: runChangesOf(steps).map((change) => ({
			...change,
			summary:
				run.changes.find((each) => each.channel === change.channel)?.summary ??
				change.summary,
		})),
		ranked: ranked.changes,
		rankedSubgraphs: ranked.subgraphs,
		seeding: ranked.seeding,
	};
}

/** The view of a run; undefined when the records know no such run. */
function viewOf(source: StateSource, run: RunRef): RunStateView | undefined {
	const thread = source.threadOf(run);
	if (!thread) return undefined;
	const runs = StateReading.thread(source, thread).runs;
	const declared = source.schemas(run.graphId)?.state_schema as
		| { properties?: Record<string, unknown> }
		| undefined;
	const mismatches = StateReading.check(source, run) ?? [];
	return {
		address: runs.length > 1 ? threadAddress(thread) : runAddress(run),
		graphId: run.graphId,
		threadId: thread.threadId,
		run: run.name,
		runs: runs.map((each) => viewRunOf(source, each)),
		channels: (StateReading.schema(source, run.graphId) ?? []).map(
			(channel) => ({
				...channel,
				address: `${run.graphId}/state:${channel.channel}`,
			}),
		),
		declared: declared?.properties ?? null,
		mismatches: mismatches.map((mismatch) => ({
			address: `${runAddress(run)}/${mismatch.stepRef}:${mismatch.path}`,
			step: mismatch.step,
			path: mismatch.path,
			rule: mismatch.rule,
			expected: mismatch.expected,
			actual: mismatch.actual,
		})),
		hasState: source.checkpoints(run).length > 0,
	};
}

/** What the run's header says of its state; undefined when the records know no such run. */
function headOf(source: StateSource, run: RunRef): RunStateHead | undefined {
	const thread = source.threadOf(run);
	if (!thread) return undefined;
	return {
		runs: source.runsOfThread(thread).map((each) => ({
			run: each.name,
			changed: StateReading.channelNamesChangedBy(source, each),
		})),
		mismatches: (StateReading.check(source, run) ?? []).length,
	};
}

export const StateView = { of: viewOf, headOf };
