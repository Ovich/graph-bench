// state (graph-bench-state §3): a LangGraph state as it is and as it changed, read from the records for `show` and
// the read API. Reads only the records; never touches calls/ (graph-bench-state#D17).

import type { Pause } from "../lib/work-slices";
import {
	APP_STARTED_BY,
	type Records,
	type RecordsReader,
	type RunFacts,
} from "../records";
import { StateAnswers, type StateBounds } from "./state-answers";
import { StateReading, type StepFilter } from "./state-reading";
import { runStateSourceOf, stateSourceOf } from "./state-records";
import type { RunRef, ThreadRef } from "./state-source";
import { StateView } from "./state-view";

export type { StateBounds } from "./state-answers";
export { VALUE_CHARS } from "./state-answers";
export type { RunRef, ThreadRef } from "./state-source";
export type { RunStateAlone } from "./state-view";

type StateContext = { records: Records };

/** A turn on a thread (`--since turn:N`), or undefined when not that form. */
function turnOfText(typed: string): number | undefined {
	const turn = /^turn:(\d+)$/.exec(typed)?.[1];
	return turn === undefined ? undefined : Number(turn);
}

/** Why a run by the app has no step kept (T83): what its hook said, or a hook that keeps none; none for another's. */
function noStepsWhyOf(records: RecordsReader, run: RunRef): string | undefined {
	const row = records.runs.get(run);
	if (row?.startedBy !== APP_STARTED_BY) return undefined;
	const said = records.entries.stepsOutOf(row.runId);
	return said
		? `a run from the app, its steps not recorded: ${said}`
		: "a run from the app: the hook keeps its calls and store, not its state";
}

/** The runs read over one source: near ones are often of one thread, and share their values. */
const RUNS_A_SOURCE = 50;

export const State = {
	steps: (context: StateContext, run: RunRef, filter?: StepFilter) =>
		StateReading.steps(stateSourceOf(context), run, filter),
	changed: (
		context: StateContext,
		at: RunRef | ThreadRef,
		path: string,
		sinceTurn?: number,
	) => StateReading.changed(stateSourceOf(context), at, path, sinceTurn),
	find: (context: StateContext, run: RunRef, text: string) =>
		StateReading.find(stateSourceOf(context), run, text),
	check: (context: StateContext, run: RunRef, allSteps?: boolean) =>
		StateReading.check(stateSourceOf(context), run, allSteps),
	schema: (context: StateContext, graphId: string, channel?: string) =>
		StateReading.schema(stateSourceOf(context), graphId, channel),
	thread: (context: StateContext, thread: ThreadRef) =>
		StateReading.thread(stateSourceOf(context), thread),
	turnOfText,
	/** A run's changes ranked and shaped, seeding on a thread's first run (graph-bench-large-state#D1–#D3). */
	ranked: (context: StateContext, run: RunRef) =>
		StateReading.ranked(stateSourceOf(context), run),
	/** Every write of a channel over a thread (graph-bench-large-state US3). */
	channelLog: (context: StateContext, thread: ThreadRef, channel: string) =>
		StateReading.channelLog(stateSourceOf(context), thread, channel),
	/** One checkpoint's channels, the run's last when none named (graph-bench-large-state US4). */
	snapshot: (context: StateContext, run: RunRef, checkpointId?: string) =>
		StateReading.snapshot(stateSourceOf(context), run, checkpointId),
	/** The State tool's view of a run and its thread (graph-bench-state#D11); undefined for a run not recorded. */
	view: (context: StateContext, run: RunRef) =>
		StateView.of(stateSourceOf(context), run),
	/** Many runs' states, each without its thread's other runs and every cost: a range's rows, their values whole. */
	ofRuns: (context: { records: RecordsReader }) => {
		const sourceNow = () => ({
			...runStateSourceOf(context),
			marksOnly: true as const,
		});
		let source = sourceNow();
		let read = 0;
		return async (run: RunFacts, pause: Pause) => {
			// what a source has read is held as long as it is
			if (++read % RUNS_A_SOURCE === 0) source = sourceNow();
			// the two longest pieces, each kept by the source for the reading below
			source.checkpoints(run);
			await pause();
			StateReading.steps(source, run);
			await pause();
			return StateView.aloneOf(source, run, () => {
				const row = context.records.runs.get(run);
				return row
					? {
							input: context.records.entries.inputOf(row),
							values: row.values,
							stepsOut: context.records.entries.stepsOutOf(row.runId),
						}
					: {};
			});
		};
	},
	/** A graph's channels as declared, each its address; none where its schema was never read. */
	channels: (context: { records: RecordsReader }, graphId: string) =>
		StateView.channelsOf(runStateSourceOf(context), graphId),
	/** What the page's header and picker say of a run's state, without a value of it. */
	head: (context: StateContext, run: RunRef) =>
		StateView.headOf(stateSourceOf(context), run),
	/** `show`'s state forms (graph-bench-state#D6, #D7): bounded, every line its address. */
	show: {
		steps: (
			context: StateContext,
			run: RunRef,
			options: { node?: string; steps?: boolean; all?: boolean } & StateBounds,
		) =>
			StateAnswers.steps(context, stateSourceOf(context), run, {
				...options,
				noCheckpointsWhy: noStepsWhyOf(context.records, run),
			}),
		changed: (
			context: StateContext,
			at: RunRef | ThreadRef,
			path: string,
			options: { sinceTurn?: number } & StateBounds,
		) =>
			StateAnswers.changed(context, stateSourceOf(context), at, path, options),
		find: (
			context: StateContext,
			run: RunRef,
			text: string,
			bounds: StateBounds,
		) => StateAnswers.find(context, stateSourceOf(context), run, text, bounds),
		check: (
			context: StateContext,
			run: RunRef,
			options: { allSteps?: boolean } & StateBounds,
		) => StateAnswers.check(context, stateSourceOf(context), run, options),
		/** `--check` on a thread: every run of it (V1-5). */
		threadCheck: (
			context: StateContext,
			thread: ThreadRef,
			options: { allSteps?: boolean } & StateBounds,
		) =>
			StateAnswers.threadCheck(
				context,
				stateSourceOf(context),
				thread,
				options,
			),
		schema: (
			context: StateContext,
			graphId: string,
			options: { channel?: string } & StateBounds,
		) => StateAnswers.schema(context, stateSourceOf(context), graphId, options),
		thread: (context: StateContext, thread: ThreadRef, bounds: StateBounds) =>
			StateAnswers.thread(context, stateSourceOf(context), thread, bounds),
		/** a channel's log over a thread (graph-bench-large-state#D4) */
		channelLog: (
			context: StateContext,
			thread: ThreadRef,
			channel: string,
			bounds: StateBounds,
		) =>
			StateAnswers.channelLog(
				context,
				stateSourceOf(context),
				thread,
				channel,
				bounds,
			),
		value: (
			context: StateContext,
			run: RunRef,
			stepRef: string,
			path: string,
			bounds: StateBounds,
		) =>
			StateAnswers.value(
				context,
				stateSourceOf(context),
				run,
				stepRef,
				path,
				bounds,
			),
	},
};
