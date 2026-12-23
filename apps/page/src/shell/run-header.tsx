// The one header line: which graph and run, the tools, the run's facts said once. The rest of what the run carries
// (thread, start, who started it, channels changed, capture) is one press away, in Run details.
import {
	type CallRow,
	type RunDetail,
	type RunStateView,
	shownStatusOf,
} from "@graph-bench/contracts";
import { type ReactNode, useRef, useState } from "react";
import type { OpenRun } from "../calls";
import { runCostWordsOf } from "../cost";
import { countOf } from "../lib/amount-words";
import { DenseDollars } from "../lib/dense-dollars";
import { useDismiss } from "../lib/dismiss";
import { useKeyboardTip } from "../lib/explained";
import { releaseFocusAfterPointer } from "../lib/page-key";
import { runDurationOf, SummaryStrip } from "../runs";
import { TOOL_ICONS } from "./icons";
import { PAGE_TOOLS, type PageTool } from "./page-tools";
import { TabMark, useTabMarks } from "./tab-mark";

export function RunHeader(props: {
	graphName: string;
	run?: RunDetail;
	runName?: string;
	failedCalls: CallRow[];
	runState?: RunStateView;
	onOpenCall: (number: string) => void;
	/** L-6: opens the run a nested run is nested in. */
	onFollowNesting?: OpenRun;
	liveSeq: number;
	tool: PageTool;
	/** Whether a tool's tab is shown: Store only for a run with store calls. */
	isOffered: (tool: PageTool) => boolean;
	/** Why the run has no Store tab, said in its details (L-c). */
	storeAbsence?: string;
	onTool: (tool: PageTool) => void;
	onGraphs: () => void;
	runPicker: ReactNode;
}) {
	const { run } = props;
	const marks = useTabMarks({
		graphId: props.graphName,
		run,
		failedCalls: props.failedCalls,
		state: props.runState,
		liveSeq: props.liveSeq,
	});
	return (
		<header className="hd" data-component="top-bar">
			<button
				type="button"
				className="hd-graph"
				data-testid="graph-name"
				data-component="graph-switcher"
				title={`${props.graphName} · g: switch graph`}
				onClick={props.onGraphs}
			>
				{props.graphName}
			</button>
			<span className="hd-sep">/</span>
			{props.runPicker}
			<div className="tabs" role="tablist" data-component="tool-tabs">
				{PAGE_TOOLS.map(
					(each, index) =>
						props.isOffered(each.tool) && (
							<ToolTab
								key={each.tool}
								tool={each.tool}
								label={each.label}
								toolKey={index + 1}
								isOn={props.tool === each.tool}
								mark={marks[each.tool]}
								onTool={props.onTool}
							/>
						),
				)}
			</div>
			<span className="grow" />
			{run && (
				<RunFacts
					run={run}
					failedCalls={props.failedCalls}
					runState={props.runState}
					onOpenCall={props.onOpenCall}
					onFollowNesting={props.onFollowNesting}
					withoutCost={props.tool === "cost"}
					storeAbsence={props.storeAbsence}
				/>
			)}
		</header>
	);
}

/** A tool's tab: its icon, its name, its mark; reached by the keyboard, its name and key said in a tip (D1-3). */
function ToolTab(props: {
	tool: PageTool;
	label: string;
	/** The digit that opens it. */
	toolKey: number;
	isOn: boolean;
	mark?: string;
	onTool: (tool: PageTool) => void;
}) {
	const says = `${props.label} (${props.toolKey})`;
	const { reached, tip } = useKeyboardTip(says);
	return (
		<button
			type="button"
			role="tab"
			aria-selected={props.isOn}
			className={props.isOn ? "tab on" : "tab"}
			data-testid={`tool-tab-${props.tool}`}
			title={says}
			{...reached}
			onClick={(event) => {
				props.onTool(props.tool);
				releaseFocusAfterPointer(event);
			}}
		>
			{TOOL_ICONS[props.tool]}
			<span className="tab-label">{props.label}</span>
			<TabMark tool={props.tool} words={props.mark} />
			{tip}
		</button>
	);
}

/** `3.9 s`, `8 min 18 s`, `12.0 s so far` while the run runs; `—` for a run that ended with no end time recorded (D18). */
export function runTimeWords(run: RunDetail): string {
	if (!run.endedAt) return run.status === "running" ? runDurationOf(run) : "—";
	const ms = Date.parse(run.endedAt) - Date.parse(run.startedAt);
	return ms >= 100_000
		? `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`
		: runDurationOf(run);
}

/** Status, time, calls, cost; pressed, everything else the run carries. */
function RunFacts(props: {
	run: RunDetail;
	failedCalls: CallRow[];
	runState?: RunStateView;
	onOpenCall: (number: string) => void;
	onFollowNesting?: OpenRun;
	/** Cost opens with the total: it is not said twice. */
	withoutCost?: boolean;
	storeAbsence?: string;
}) {
	const { run } = props;
	const [open, setOpen] = useState(false);
	const root = useRef<HTMLDivElement>(null);
	useDismiss(open, root, () => setOpen(false));
	const status = shownStatusOf(run);
	const time = runTimeWords(run);
	return (
		<div className="runfacts" ref={root}>
			<button
				type="button"
				className="runfacts-b"
				aria-expanded={open}
				title={`run details: thread, start, who started it, channels changed${props.storeAbsence ? `, why no Store tab (${props.storeAbsence})` : ""}`}
				data-testid="run-details-button"
				onClick={() => setOpen((was) => !was)}
			>
				<span className={`pill s-${status}`}>{status}</span>
				<span className="rf">{time}</span>
				<span className="rf rf-calls">{countOf(run.calls, "call")}</span>
				{!props.withoutCost && (
					<span className="rf rf-cost">
						{typeof run.cost === "number" && run.calls > 0 ? (
							<DenseDollars dollars={run.cost} />
						) : run.cost === undefined ? (
							"—"
						) : (
							runCostWordsOf(run.cost, run.calls, props.failedCalls.length)
						)}
					</span>
				)}
				<span className="hd-chev" aria-hidden="true">
					▾
				</span>
			</button>
			{open && (
				<div className="rundetails" data-testid="run-details">
					<SummaryStrip
						run={run}
						failedCalls={props.failedCalls}
						channelsChanged={props.runState?.runs
							.find((each) => each.run === run.name)
							?.changes.map((change) => change.channel)}
						storeAbsence={props.storeAbsence}
						onOpenCall={(number) => {
							setOpen(false);
							props.onOpenCall(number);
						}}
						onOpenRun={
							props.onFollowNesting &&
							((graphId, runName, call) => {
								setOpen(false);
								props.onFollowNesting?.(graphId, runName, call);
							})
						}
					/>
				</div>
			)}
		</div>
	);
}
