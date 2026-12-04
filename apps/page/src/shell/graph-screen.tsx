// A graph's screen (see-graph#D27, calls#D22): its state banner, its run's failure and summary, and the tool chosen.
import type { ReactNode } from "react";
import { CacheTool } from "../cache";
import { CallsTool } from "../calls";
import { CostTool } from "../cost";
import { GraphTool } from "../graph";
import { RunFailedBanner, runDurationOf, SummaryStrip } from "../runs";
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
}) {
	const { shownGraph, shownRun, calls, view, failedCalls } = props.shown;
	const { graphId, tool, liveSeq } = props;
	const strip = shownRun && (
		<SummaryStrip run={shownRun} failedCalls={failedCalls} />
	);
	return (
		<>
			{shownGraph?.state !== undefined && shownGraph.state !== "up" && (
				<div className="banner" data-testid="graph-state-banner">
					{stateWords(shownGraph.state, props.shown.serverUrl)}
				</div>
			)}
			{shownRun && <RunFailedBanner run={shownRun} calls={calls.rows} />}
			{/* The Graph tool holds the strip in its own right pane, above Tasks (prototype v17). */}
			{tool !== "graph" && strip}
			<ShownTool
				tool={tool}
				graph={
					<GraphTool
						nodeCalls={props.shown.nodeCalls}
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
							opened={calls.opened}
							openedNumber={props.shown.openedCall}
							following={props.following}
							onOpenLab={props.onOpenLab}
							onOpen={props.onOpenCall}
						/>
					) : (
						<NoRunYet graphId={graphId} tool="calls" />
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
						<NoRunYet graphId={graphId} tool="cost" />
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
						<NoRunYet graphId={graphId} tool="cache" />
					)
				}
			/>
		</>
	);
}

/** The tool chosen (calls#D22). */
function ShownTool(props: {
	tool: PageTool;
	graph: ReactNode;
	calls: ReactNode;
	cost: ReactNode;
	cache: ReactNode;
}) {
	switch (props.tool) {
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

/** A tool of a graph with no run yet: the command that makes one (calls#D21). */
function NoRunYet(props: { graphId: string; tool: PageTool }) {
	return (
		<div className="empty" data-testid={`${props.tool}-no-run`}>
			No run of <span className="m mono">{props.graphId}</span> yet:{" "}
			<span className="m mono">
				gbench run {props.graphId} --input '@example'
			</span>
		</div>
	);
}
