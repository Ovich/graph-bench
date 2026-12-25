// The State tool's view (graph-bench-state#D11, US10): the run's thread, each run's steps, the declared channels and
// the run's mismatches, built from the same readings `show` answers from (`StateReading`), never a second reading.
import {
	type MismatchItem,
	type RangeState,
	type RankedChange,
	type RunChannelChange,
	type RunStateHead,
	type RunStateView,
	redactedAs,
	type StateViewChange,
	type StateViewRun,
	type StateViewStep,
} from "@graph-bench/contracts";
import { runAddress, threadAddress } from "./state-answers";
import { StateReading, type StateStep, turnOf } from "./state-reading";
import type { RunOnThread, RunRef, StateSource } from "./state-source";

type ReadStep = StateStep;

/** A run's state as a range's row holds it, its values whole. */
export type RunStateAlone = Omit<RangeState, "nestedRun" | "ranked"> & {
	ranked: RankedChange[];
};

type Channels = Record<string, unknown>;
const isChannels = (value: unknown): value is Channels =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const MESSAGE_TYPES: Record<string, string> = {
	AIMessage: "ai",
	HumanMessage: "human",
	SystemMessage: "system",
	ToolMessage: "tool",
};

/** Each message an app gave its graph as an object (`{lc: 1, id, kwargs}`), written as the state gives it back. */
function withPlainMessages(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(withPlainMessages);
	if (!isChannels(value)) return value;
	const type =
		value.lc === 1 && Array.isArray(value.id) && isChannels(value.kwargs)
			? MESSAGE_TYPES[String(value.id.at(-1))]
			: undefined;
	if (type) return { ...(value.kwargs as Channels), type };
	return Object.fromEntries(
		Object.entries(value).map(([key, each]) => [key, withPlainMessages(each)]),
	);
}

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

/** What a run did to its state, whatever its calls came to. */
function runStateOf(
	source: StateSource,
	run: Omit<RunOnThread, "calls" | "tokens" | "costUsd" | "readShare"> & {
		turn: number;
		changes: RunChannelChange[];
	},
): Omit<StateViewRun, "calls" | "costUsd" | "readShare"> {
	const steps = StateReading.steps(source, run);
	const ranked = StateReading.ranked(source, run);
	return {
		address: runAddress(run),
		run: run.name,
		turn: run.turn,
		status: run.status,
		startedAt: run.startedAt,
		input: run.input ?? null,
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

const viewRunOf = (
	source: StateSource,
	run: Parameters<typeof runStateOf>[1] & RunOnThread,
): StateViewRun => ({
	...runStateOf(source, run),
	calls: run.calls,
	costUsd: run.costUsd,
	readShare: run.readShare ?? null,
});

/** A run's mismatches at its last step against the declared schema, each with its address. */
const mismatchItemsOf = (source: StateSource, run: RunRef): MismatchItem[] =>
	(StateReading.check(source, run) ?? []).map((mismatch) => ({
		address: `${runAddress(run)}/${mismatch.stepRef}:${mismatch.path}`,
		step: mismatch.step,
		path: mismatch.path,
		rule: mismatch.rule,
		expected: mismatch.expected,
		actual: mismatch.actual,
	}));

/** A graph's channels as declared; none where its schema was never read. */
const channelsOf = (source: StateSource, graphId: string) =>
	(StateReading.schema(source, graphId) ?? []).map((channel) => ({
		...channel,
		address: `${graphId}/state:${channel.channel}`,
	}));

/** The view of a run; undefined when the records know no such run. */
function viewOf(source: StateSource, run: RunRef): RunStateView | undefined {
	const thread = source.threadOf(run);
	if (!thread) return undefined;
	const runs = StateReading.thread(source, thread).runs;
	const declared = source.schemas(run.graphId)?.state_schema as
		| { properties?: Record<string, unknown> }
		| undefined;
	return {
		address: runs.length > 1 ? threadAddress(thread) : runAddress(run),
		graphId: run.graphId,
		threadId: thread.threadId,
		run: run.name,
		runs: runs.map((each) => viewRunOf(source, each)),
		channels: channelsOf(source, run.graphId),
		declared: declared?.properties ?? null,
		mismatches: mismatchItemsOf(source, run),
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

/** The step a run with none recorded is read by: what it ended with. */
const ENDED = "ended";

/**
 * A run's state alone, as a range lists it; undefined for one with nothing of its state recorded. One whose steps were not
 * recorded is read as if a turn before had left what it was given: its changes are what it ended with against that, none
 * where that was not kept.
 */
function aloneOf(
	source: StateSource,
	run: Omit<RunOnThread, "calls" | "tokens" | "costUsd">,
	{
		input,
		values,
		stepsOut,
	}: { input?: unknown; values?: unknown; stepsOut?: string } = {},
): RunStateAlone | undefined {
	const turn = turnOf(source, run);
	const { graphId } = run;
	const stateIn = (from: StateSource) => {
		const { input: _, ...its } = runStateOf(from, {
			...run,
			turn,
			changes: [],
		});
		const { prior, after } = StateReading.endsOf(from, run);
		return {
			...its,
			changes: its.changes.map(({ channel, writer }) => ({
				channel,
				writer,
				old: prior[channel],
				new: after[channel],
			})),
		};
	};
	if (source.checkpoints(run).length)
		return {
			...stateIn(source),
			graphId,
			stepsRecorded: true,
			endRecorded: true,
			end: StateReading.snapshot(source, run)?.rows ?? [],
			mismatches: mismatchItemsOf(source, run),
		};
	const given = isChannels(input) ? (withPlainMessages(input) as Channels) : {};
	const endRecorded = isChannels(values);
	const ended = { ...given, ...(endRecorded ? values : {}) };
	if (Object.keys(ended).length === 0) return undefined;
	// the hook redacts what a run gave back, not what it was given
	const before = redactedAs(given, ended) as typeof given;
	const turnBefore = { ...run, name: "" };
	const kept: StateSource = {
		...source,
		runsOfThread: () =>
			[turnBefore, run].map((each) => ({
				...each,
				calls: 0,
				tokens: null,
				costUsd: null,
			})),
		checkpoints: ({ name }) => [
			{
				checkpointId: ENDED,
				parentId: null,
				namespace: "",
				step: 0,
				source: null,
				next: [],
				values: name === run.name ? ended : before,
			},
		],
	};
	return {
		...stateIn(kept),
		steps: [],
		graphId,
		stepsRecorded: false,
		...(stepsOut ? { stepsOut } : {}),
		endRecorded,
		end: (StateReading.snapshot(kept, run)?.rows ?? []).map((channel) => ({
			...channel,
			address: runAddress(run),
			step: null,
		})),
		mismatches: [],
	};
}

export const StateView = { of: viewOf, headOf, aloneOf, channelsOf };
