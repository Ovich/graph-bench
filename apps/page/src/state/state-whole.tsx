// What is opened of one run's state, read whole from its own routes: a range's rows hold their values cut.
import {
	type ClientReading,
	isSame,
	type RangeState,
	type RunDetail,
	type RunStateView,
	type StateSnapshot,
} from "@graph-bench/contracts";
import { useMemo } from "react";
import {
	type CallLinks,
	type CallPlace,
	callsOfStep,
	linkCalls,
	useRunCalls,
} from "../calls";
import { clientPathOf, useClientReading } from "../client";
import { JsonViewer, ValueDiff } from "../lib/json-viewer";
import { Loading } from "../lib/loading";
import { readJson } from "../lib/read-json";
import { useReadJson } from "../lib/use-read-json";
import { ChannelPane, Declared, Misfits } from "./channel-pane";
import type { StateRow } from "./state-lines";
import { channelRowsOf, type RootStep, rootStepsOf } from "./state-rows";
import { statePathOf } from "./state-text";
import type { OnOpenNode, StateLinks } from "./step-tasks";

export const snapshotPathOf = (of: RangeState, step?: RootStep) =>
	`${statePathOf(of.graphId, of.run)}/snapshot${step ? `?checkpoint=${encodeURIComponent(step.step.checkpointId)}` : ""}`;

/** Where a run's state leads: its steps, its nodes on Graph, its model calls. */
export function useStateLinks(
	of: RangeState | undefined,
	liveSeq: number,
	to: {
		pickedCall?: string;
		onStep: (of: RangeState, step: number) => void;
		onOpenNode: OnOpenNode;
		onOpenCall: (call: CallPlace) => void;
	},
): StateLinks {
	const run = useReadJson<RunDetail>(
		of &&
			`/api/runs/${encodeURIComponent(of.graphId)}/${encodeURIComponent(of.run)}`,
		liveSeq,
	);
	const detail = run && "value" in run ? run.value : undefined;
	const { rows } = useRunCalls(of?.graphId, of?.run, undefined, liveSeq);
	const linked = useMemo(
		(): CallLinks | undefined => detail && linkCalls(detail, rows),
		[detail, rows],
	);
	return {
		onStep: (step) => of && to.onStep(of, step),
		onOpenNode: (node, at) => of && to.onOpenNode(of, node, at),
		onOpenCall: (call) =>
			of && to.onOpenCall({ graphId: of.graphId, run: of.run, call }),
		callsOf: (step, node) =>
			detail && linked ? callsOfStep(detail, linked, step, node) : [],
		callsOfTask: (taskId) => linked?.ofTask.get(taskId),
		pickedCall: to.pickedCall,
	};
}

/** A channel opened, at a step of its run or at its end. */
export function OpenedChannel(props: {
	line: StateRow;
	stepAt?: number;
	links: StateLinks;
	liveSeq: number;
}) {
	const { line, stepAt } = props;
	const { of } = line;
	const read = useReadJson<RunStateView>(
		statePathOf(of.graphId, of.run),
		props.liveSeq,
	);
	const snapshot = useReadJson<StateSnapshot>(
		of.stepsRecorded
			? snapshotPathOf(
					of,
					stepAt === undefined ? undefined : line.steps[stepAt],
				)
			: undefined,
		props.liveSeq,
	);
	const whole = useMemo(() => {
		if (!read || !("value" in read) || !snapshot || !("value" in snapshot))
			return undefined;
		const view = read.value;
		const run = view.runs.find((each) => each.run === of.run);
		if (!run) return undefined;
		const steps = rootStepsOf(run);
		const row = channelRowsOf(view, run, steps, snapshot.value.rows).find(
			({ key }) => key === line.row.key,
		);
		return row && { view, run, steps, row };
	}, [read, snapshot, of.run, line.row.key]);
	const failed = [read, snapshot].find((each) => each && "problem" in each);
	if (failed && "problem" in failed)
		return (
			<div className="f call-reading" data-testid="state-read-failed">
				the state could not be read ({failed.problem}); trying again
			</div>
		);
	if (!of.stepsRecorded)
		return (
			<GivenAndLeft
				line={line}
				view={read && "value" in read ? read.value : undefined}
				liveSeq={props.liveSeq}
			/>
		);
	return whole ? (
		<ChannelPane
			{...whole}
			stepAt={stepAt}
			links={props.links}
			liveSeq={props.liveSeq}
		/>
	) : (
		<Loading testId="state-reading" what="reading the channel…" />
	);
}

const heldIn = (value: unknown, channel: string): unknown =>
	value !== null && typeof value === "object"
		? (value as Record<string, unknown>)[channel]
		: undefined;

/** A channel of a run whose steps were not recorded: what the run was given of it, and what it ended with. */
function GivenAndLeft(props: {
	line: StateRow;
	view?: RunStateView;
	liveSeq: number;
}) {
	const { of, row } = props.line;
	const read = useClientReading(of.graphId, of.run, props.liveSeq);
	if (read.reading === "pending")
		return <Loading testId="state-reading" what="reading the channel…" />;
	if (read.reading === "failed")
		return (
			<div className="f call-reading">
				it could not be read ({read.problem}); trying again
			</div>
		);
	const { in: given, output } = read.value;
	const came = heldIn(given[0]?.value, row.channel);
	const left = heldIn(output, row.channel);
	const isChanged = came !== undefined && !isSame(came, left);
	const sides = !of.endRecorded
		? ([["Given to the run", came]] as const)
		: isChanged || came === undefined
			? ([["What the run ended with", left]] as const)
			: ([["Given to the run, and what it ended with", left]] as const);
	return (
		<div
			className="chanpane"
			data-testid="state-channel"
			data-component="state-channel"
		>
			<Misfits row={row} />
			<p className="f">
				{of.endRecorded
					? "The run's steps were not recorded: when it was written, and by which node, is not known."
					: "The end of the run was not recorded: what it changed is not known."}
			</p>
			{of.endRecorded && isChanged && (
				<section data-component="channel-diff">
					<h4>Changed by this run</h4>
					<ValueDiff old={came} now={left} path={row.channel} />
				</section>
			)}
			{sides.map(([title, value]) => (
				<section key={title}>
					<h4>
						{title}
						{value === undefined && <small>nothing of it</small>}
					</h4>
					{value !== undefined && (
						<JsonViewer value={value} path={row.channel} openDepth={1} />
					)}
				</section>
			))}
			<Declared view={props.view} row={row} />
		</div>
	);
}

/** A row's value whole, for `y`: at the step shown, or at the run's end. */
export async function wholeValueOf(
	{ of, row, steps }: StateRow,
	stepAt?: number,
): Promise<unknown> {
	if (!of.stepsRecorded) {
		const read = await readJson<ClientReading>(
			clientPathOf(of.graphId, of.run),
		);
		if (!("value" in read)) return undefined;
		const { in: given, output } = read.value;
		return heldIn(of.endRecorded ? output : given[0]?.value, row.channel);
	}
	const read = await readJson<StateSnapshot>(
		snapshotPathOf(of, stepAt === undefined ? undefined : steps[stepAt]),
	);
	return "value" in read
		? read.value.rows.find(({ channel }) => channel === row.channel)?.value
		: undefined;
}
