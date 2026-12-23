// A graph's screen (see-graph#D27, calls#D22): its state banner, its run's failure and summary, and the tool chosen.
import { type GraphServingState, isAppServer } from "@graph-bench/contracts";
import type { ReactNode } from "react";
import type { FromClient } from "../attention";
import { CacheTool } from "../cache";
import { CallsTool, type OpenRun } from "../calls";
import { ClientTool, type StateWriteLink } from "../client";
import { CostTool } from "../cost";
import { GraphTool } from "../graph";
import { Loading } from "../lib/loading";
import {
	APP_RUN_NOTE,
	isAppStartedRun,
	RunFailedBanner,
	runsReadProblemWords,
} from "../runs";
import { StateTool } from "../state";
import { type RunStore, StoreTool } from "../store";
import type { PageTool } from "./page-tools";
import { graphBannerOf } from "./serving-state-words";
import type { ShownGraph } from "./use-shown-graph";

export function GraphScreen(props: {
	graphId: string;
	shown: ShownGraph;
	liveSeq: number;
	tool: PageTool;
	/** The shown run's store, read once for its tab and its tool. */
	store: RunStore;
	onOpenLab: (lab: string) => void;
	onOpenCall: (call: string | undefined) => void;
	/** From another page: a model call in Calls, a node in Graph, a step in State. */
	onGoToCall: (call: string) => void;
	onGoToNode: (node: string, task?: string) => void;
	onGoToStep: (step: number, channel?: string) => void;
	onOpenRun: (run: string) => void;
	/** L-6: opens a run of another graph the shown run is nested in or holds nested. */
	onFollowNesting: OpenRun;
	/** Client's `change` row to the state write it names: State opens there (one-design#D4). */
	onOpenStateWrite: (link: StateWriteLink) => void;
	/** Calls' count of custom events to the Client tool. */
	onOpenClient: () => void;
	/** State was opened from a Client `change` row (one-design#D13): the state write, and the row to go back to. */
	fromClient?: FromClient;
	onBackToClient: () => void;
}) {
	const { shownGraph, shownRun, calls, view, runReading } = props.shown;
	const { graphId, tool, liveSeq } = props;
	const noRunOf = (shownTool: PageTool) =>
		runReading ? (
			<RunReading problem={view.runsProblem} />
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
			{shownGraph?.state !== undefined &&
				isServerBannered(
					shownGraph.state,
					appRun || (shownRun !== undefined && isAppStartedRun(shownRun)),
				) && (
					<div
						className={banner.isError ? "banner err" : "banner"}
						data-testid="graph-state-banner"
						data-component={bannerNameOf(shownGraph.state)}
					>
						{banner.words}
					</div>
				)}
			{shownRun && (
				<RunFailedBanner
					run={shownRun}
					calls={calls.rows}
					onOpenCall={props.onGoToCall}
				/>
			)}
			<div className="toolwrap">
				<ShownTool
					tool={tool}
					client={
						appRun ? (
							<AppRunNote />
						) : shownRun ? (
							<ClientTool
								key={shownRun.name}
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
								key={`${shownRun.graphId}/${shownRun.name}`}
								run={shownRun}
								calls={calls.rows}
								pickedCall={props.shown.openedCall}
								onOpenCall={props.onGoToCall}
								onOpenNode={props.onGoToNode}
								liveSeq={liveSeq}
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
						) : runReading ? (
							// V3-15: the run is read before the graph is drawn bare, as the other tools wait for it
							<RunReading problem={view.runsProblem} />
						) : (
							<GraphTool
								key={`${graphId}/${shownRun?.name ?? ""}`}
								graphId={graphId}
								calls={calls.rows}
								openedCall={props.shown.openedCall}
								to={{
									onOpenCall: props.onGoToCall,
									onOpenStep: props.onGoToStep,
								}}
								liveSeq={liveSeq}
								served={view.served}
								{...(props.shown.notDrawn
									? { notDrawn: props.shown.notDrawn }
									: {})}
								run={shownRun}
								resumedFrom={view.resumedFrom}
								xray={view.xray}
								onXray={view.setXray}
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
								onOpenRun={props.onFollowNesting}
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
								run={shownRun}
								rows={calls.rows}
								opened={calls.opened}
								openedNumber={props.shown.openedCall}
								onOpen={props.onOpenCall}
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
								run={shownRun}
								opened={calls.opened}
								openedNumber={props.shown.openedCall}
								onOpen={props.onOpenCall}
							/>
						) : (
							noRunOf("cache")
						)
					}
					store={
						shownRun ? (
							<StoreTool
								key={`${shownRun.graphId}/${shownRun.name}`}
								run={shownRun}
								calls={calls.rows}
								reading={props.store.reading}
								pickedCall={props.shown.openedCall}
								onOpenCall={props.onGoToCall}
							/>
						) : (
							noRunOf("store")
						)
					}
				/>
			</div>
		</>
	);
}

/**
 * A server restarting on its own URL is said in the menu's server row alone (T50): no banner over the screen; nor over
 * an app-captured run, whose calls come from the hook, not from a server.
 */
export const isServerBannered = (
	state: GraphServingState,
	isAppCaptured: boolean,
): boolean =>
	!isAppCaptured &&
	state !== "up" &&
	state !== "reloading" &&
	state !== "cant-reach";

/** A graph state's banner by its prototype name: the server the graph is on is down, or the server no longer serves the graph. */
function bannerNameOf(state: GraphServingState): string | undefined {
	switch (state) {
		case "gone":
			return "not-served-banner";
		case "cant-reach":
		case "unhealthy":
		case "not-agent-server":
		case "needs-credentials":
			return "server-down-banner";
		case "up":
		case "reloading":
		case "not-attached":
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
	store: ReactNode;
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
		case "store":
			return props.store;
		default: {
			const unknownTool: never = props.tool;
			throw new Error(`an unknown tool: ${String(unknownTool)}`);
		}
	}
}

/** A tool while its run is read: the strip above says "…", the tool says it reads (experience-fixes#D13). */
/** The run being read; its graph's runs read and failed, said, as they are read again: never an endless loader. */
function RunReading(props: { problem?: string }) {
	return props.problem ? (
		<div className="empty" data-testid="runs-read-failed">
			{runsReadProblemWords(props.problem)}
		</div>
	) : (
		<Loading testId="run-reading" what="reading the run…" />
	);
}

/** A tool of a graph with no run yet: what is missing, and that the agent runs it; never a command (the page speaks to the human). */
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
			{APP_RUN_NOTE}
		</div>
	);
}
