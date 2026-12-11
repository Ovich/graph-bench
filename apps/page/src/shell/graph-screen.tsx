// A graph's screen (see-graph#D27, calls#D22): its state banner, its run's failure and summary, and the tool chosen.
import {
	type GraphServingState,
	isAppServer,
	isModelCall,
} from "@graph-bench/contracts";
import type { ReactNode } from "react";
import type { FromClient } from "../attention";
import { CacheTool } from "../cache";
import { CallsTool } from "../calls";
import { ClientTool, type StateWriteLink } from "../client";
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
import { graphBannerOf } from "./serving-state-words";
import { useRunChannelsChanged } from "./use-run-channels";
import type { ShownGraph } from "./use-shown-graph";

export function GraphScreen(props: {
	graphId: string;
	shown: ShownGraph;
	liveSeq: number;
	tool: PageTool;
	onOpenLab: (lab: string) => void;
	onOpenCall: (call: string | undefined) => void;
	onOpenRun: (run: string) => void;
	/** Client's `change` row to the state write it names: State opens there (one-design#D4). */
	onOpenStateWrite: (link: StateWriteLink) => void;
	/** Calls' count of custom events to the Client tool. */
	onOpenClient: () => void;
	/** State was opened from a Client `change` row (one-design#D13): the state write, and the row to go back to. */
	fromClient?: FromClient;
	onBackToClient: () => void;
}) {
	const { shownGraph, shownRun, calls, view, failedCalls, runReading } =
		props.shown;
	const { graphId, tool, liveSeq } = props;
	const channelsChanged = useRunChannelsChanged(
		graphId,
		shownRun?.name,
		liveSeq,
	);
	// Until the place's run arrives, a skeleton: never the previous run's numbers under the new address (experience-fixes#D13).
	const strip = shownRun ? (
		<SummaryStrip
			run={shownRun}
			failedCalls={failedCalls}
			channelsChanged={channelsChanged}
		/>
	) : (
		runReading && <SummaryStripSkeleton />
	);
	const noRunOf = (shownTool: PageTool) =>
		runReading ? (
			<RunReading />
		) : (
			<NoRunYet graphId={graphId} tool={shownTool} />
		);
	// app-project#1261: an app run has no Agent Server behind it: no state, no client stream, no structure to draw
	const appRun = isAppServer({ url: props.shown.serverUrl });
	const banner = graphBannerOf({
		graphId,
		state: shownGraph?.state ?? "up",
		url: props.shown.serverUrl,
		since: shownGraph?.since,
	});
	return (
		<>
			{shownGraph?.state !== undefined && shownGraph.state !== "up" && (
				<div
					className={banner.isError ? "banner err" : "banner"}
					data-testid="graph-state-banner"
					data-component={bannerNameOf(shownGraph.state)}
				>
					{banner.words}
				</div>
			)}
			{shownRun && <RunFailedBanner run={shownRun} calls={calls.rows} />}
			{/* The Graph tool holds the strip in its own right pane, above Tasks (prototype v17). */}
			{/* The strip is on every other tool, State included (one-design v2-F2). */}
			{tool !== "graph" && strip}
			<ShownTool
				tool={tool}
				client={
					appRun ? (
						<AppRunNote />
					) : shownRun ? (
						<ClientTool
							run={shownRun}
							liveSeq={liveSeq}
							onOpenStateWrite={props.onOpenStateWrite}
							focusRow={props.fromClient?.row}
						/>
					) : (
						noRunOf("client")
					)
				}
				state={
					appRun ? (
						<AppRunNote />
					) : shownRun ? (
						<StateTool
							graphId={shownRun.graphId}
							runName={shownRun.name}
							liveSeq={liveSeq}
							onOpenRun={props.onOpenRun}
							fromClient={props.fromClient}
							onBackToClient={props.onBackToClient}
						/>
					) : (
						noRunOf("state")
					)
				}
				graph={
					appRun ? (
						<AppRunNote />
					) : (
						<GraphTool
							graphId={graphId}
							nodeCalls={props.shown.nodeCalls}
							callMs={calls.rows.flatMap((row) =>
								isModelCall(row) && row.tookMs !== undefined
									? [row.tookMs]
									: [],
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
					)
				}
				calls={
					shownRun ? (
						<CallsTool
							run={shownRun}
							rows={calls.rows}
							rowsReading={props.shown.callsReading}
							opened={calls.opened}
							openedNumber={props.shown.openedCall}
							capture={props.shown.serverCapture}
							onOpenLab={props.onOpenLab}
							onOpen={props.onOpenCall}
							onOpenClient={props.onOpenClient}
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

/** A tool of a graph with no run yet: what is missing, and that the agent runs it; never a command (the page speaks to the person). */
function NoRunYet(props: { graphId: string; tool: PageTool }) {
	return (
		<div
			className="empty"
			data-testid={`${props.tool}-no-run`}
			data-component="empty-state"
		>
			No run of <span className="m mono">{props.graphId}</span> yet. Ask your
			agent to run it.
		</div>
	);
}

/** An app run on a tool its Agent Server would feed: said plainly, never an error (app-project#1261). */
function AppRunNote() {
	return (
		<div className="empty" data-component="app-run-note">
			An app project's run: its calls, cost and cache, captured exactly. The
			graph drawing and the state come from an Agent Server, so an app run has
			none: open Calls.
		</div>
	);
}
