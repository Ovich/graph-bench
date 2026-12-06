// A graph's screen (see-graph#D27, calls#D22): its state banner, its run's failure and summary, and the tool chosen.
import { type GraphServingState, isModelCall } from "@graph-bench/contracts";
import type { ReactNode } from "react";
import { CacheTool } from "../cache";
import { CallsTool } from "../calls";
import { CostTool } from "../cost";
import { GraphTool } from "../graph";
import {
	RunFailedBanner,
	runDurationOf,
	SummaryStrip,
	SummaryStripSkeleton,
} from "../runs";
import { StateTool } from "../state";
import type { PageTool } from "./page-tools";
import { stateWords } from "./serving-state-words";
import type { ShownGraph } from "./use-shown-graph";

export function GraphScreen(props: {
	graphId: string;
	shown: ShownGraph;
	liveSeq: number;
	following: boolean;
	tool: PageTool;
	onOpenLab: (lab: string) => void;
	onOpenCall: (call: string | undefined) => void;
	onOpenRun: (run: string) => void;
}) {
	const { shownGraph, shownRun, calls, view, failedCalls, runReading } =
		props.shown;
	const { graphId, tool, liveSeq } = props;
	// Until the place's run arrives, a skeleton: never the previous run's numbers under the new address (experience-fixes#D13).
	const strip = shownRun ? (
		<SummaryStrip run={shownRun} failedCalls={failedCalls} />
	) : (
		runReading && <SummaryStripSkeleton />
	);
	const onThread = shownRun
		? props.shown.view.runs.filter((run) => run.threadId === shownRun.threadId)
				.length
		: 0;
	const noRunOf = (shownTool: PageTool) =>
		runReading ? (
			<RunReading />
		) : (
			<NoRunYet
				graphId={graphId}
				firstRun={shownGraph?.firstRun}
				tool={shownTool}
			/>
		);
	return (
		<>
			{shownGraph?.state !== undefined && shownGraph.state !== "up" && (
				<div
					className="banner"
					data-testid="graph-state-banner"
					data-component={bannerNameOf(shownGraph.state)}
				>
					{stateWords(shownGraph.state, props.shown.serverUrl)}
				</div>
			)}
			{shownRun && <RunFailedBanner run={shownRun} calls={calls.rows} />}
			{/* The Graph tool holds the strip in its own right pane, above Tasks (prototype v17). */}
			{/* A thread of several runs shows its totals in State, not the run's strip (V2-1, prototype p-threads 1). */}
			{tool !== "graph" && !(tool === "state" && onThread > 1) && strip}
			<ShownTool
				tool={tool}
				client={noRunOf("client")}
				state={
					shownRun ? (
						<StateTool
							graphId={shownRun.graphId}
							runName={shownRun.name}
							liveSeq={liveSeq}
							onOpenRun={props.onOpenRun}
						/>
					) : (
						noRunOf("state")
					)
				}
				graph={
					<GraphTool
						graphId={graphId}
						nodeCalls={props.shown.nodeCalls}
						callMs={calls.rows.flatMap((row) =>
							isModelCall(row) && row.tookMs !== undefined ? [row.tookMs] : [],
						)}
						served={view.served}
						structureProblem={view.structureProblem}
						run={shownRun}
						resumedFrom={view.resumedFrom}
						xray={view.xray}
						onXray={view.setXray}
						summaryStrip={strip}
						runTime={shownRun && runDurationOf(shownRun)}
					/>
				}
				calls={
					shownRun ? (
						<CallsTool
							run={shownRun}
							rows={calls.rows}
							rowsReading={props.shown.callsReading}
							opened={calls.opened}
							openedNumber={props.shown.openedCall}
							following={props.following}
							onOpenLab={props.onOpenLab}
							onOpen={props.onOpenCall}
						/>
					) : (
						noRunOf("calls")
					)
				}
				cost={
					shownRun ? (
						<CostTool
							graphId={shownRun.graphId}
							runName={shownRun.name}
							liveSeq={liveSeq}
							callsFrom={shownRun.callsFrom}
						/>
					) : (
						noRunOf("cost")
					)
				}
				cache={
					shownRun ? (
						<CacheTool
							graphId={shownRun.graphId}
							runName={shownRun.name}
							liveSeq={liveSeq}
							callsFrom={shownRun.callsFrom}
							opened={calls.opened}
							openedNumber={props.shown.openedCall}
							onOpen={props.onOpenCall}
						/>
					) : (
						noRunOf("cache")
					)
				}
			/>
		</>
	);
}

/** A graph state's banner by its prototype name: the server the graph is on is down, or the server no longer serves the graph. */
function bannerNameOf(state: GraphServingState): string | undefined {
	switch (state) {
		case "gone":
			return "not-served-banner";
		case "cant-reach":
		case "unhealthy":
		case "needs-credentials":
			return "server-down-banner";
		case "up":
		case "reloading":
			return undefined;
	}
}

/** The tool chosen (calls#D22). */
function ShownTool(props: {
	tool: PageTool;
	client: ReactNode;
	state: ReactNode;
	graph: ReactNode;
	calls: ReactNode;
	cost: ReactNode;
	cache: ReactNode;
}) {
	switch (props.tool) {
		case "client":
			return props.client;
		case "state":
			return props.state;
		case "graph":
			return props.graph;
		case "calls":
			return props.calls;
		case "cost":
			return props.cost;
		case "cache":
			return props.cache;
		default: {
			const unknownTool: never = props.tool;
			throw new Error(`an unknown tool: ${String(unknownTool)}`);
		}
	}
}

/** A tool while its run is read: the strip above says "…", the tool says it reads (experience-fixes#D13). */
function RunReading() {
	return (
		<div
			className="empty"
			data-testid="run-reading"
			data-component="empty-state"
		>
			reading the run…
		</div>
	);
}

/** A tool of a graph with no run yet: the first-run line the CLI prints, never one built here (calls#D21, experience-fixes#D7). */
function NoRunYet(props: {
	graphId: string;
	firstRun?: string;
	tool: PageTool;
}) {
	return (
		<div
			className="empty"
			data-testid={`${props.tool}-no-run`}
			data-component="empty-state"
		>
			No run of <span className="m mono">{props.graphId}</span> yet
			{props.firstRun && (
				<>
					: <span className="m mono">{props.firstRun}</span>
				</>
			)}
		</div>
	);
}
