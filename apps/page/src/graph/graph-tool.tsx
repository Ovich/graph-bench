// The Graph tool (see-graph#D26, prototype v17): the graph pane (its xray switch and the run's time on top, the graph as its server
// draws it with the run's nodes lit, ✓ on those that ran, calls#D22, the playback at its foot) beside the run's summary strip and Tasks.
import type { RunDetail, RunInterrupt } from "@graph-bench/contracts";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { DevTool } from "../lib/dev-tool";
import {
	type GraphPicture,
	pictureOf,
	playbackMomentsOf,
	runAtMoment,
	runResumeLineOf,
	type ServedGraph,
} from "./graph-drawing";
import { type GraphLayout, layoutOf } from "./graph-layout";
import { DRAWING_MARGIN, GraphViewport } from "./graph-viewport";
import { PlaybackScrubber } from "./playback-scrubber";
import { TaskTimeline } from "./task-timeline";
import type { GraphXray } from "./use-graph-view";
import "./graph-tool.css";

export function GraphTool(props: {
	/** The graph shown: its zoom is kept per graph id for the page session. */
	graphId: string;
	served: ServedGraph | null;
	structureProblem?: string;
	run?: RunDetail;
	/** The interrupt this run resumed, for the playback's position before its first task. */
	resumedFrom?: RunDetail["interrupt"];
	/** The run's summary strip, composed by the shell, drawn above Tasks (prototype v17). */
	summaryStrip?: ReactNode;
	/** The run's time, shown at the top of the graph pane. */
	runTime?: string;
	xray: GraphXray;
	onXray: (xray: GraphXray) => void;
	/** Each node's calls and tokens, keyed by its drawn id (calls#D36), as calls/ counts them. */
	nodeCalls: Map<string, NodeCalls>;
	/** How long each of the run's model calls took, for the timeline's slow-call rule (graph-bench-state#D13). */
	callMs: number[];
}) {
	const { nodeCalls } = props;
	const moments = useMemo(
		() => (props.run ? playbackMomentsOf(props.run) : []),
		[props.run],
	);
	const [position, setPosition] = useState<number | null>(null);
	const runKey = props.run ? `${props.run.graphId}/${props.run.name}` : "";
	// A new run is shown as it stands now; a scrubbed position stays while the same run refreshes.
	// biome-ignore lint/correctness/useExhaustiveDependencies: reset only when the run shown changes.
	useEffect(() => setPosition(null), [runKey]);
	const atEnd = position === null || position >= moments.length - 1;
	const shownRun =
		props.run && !atEnd
			? runAtMoment(props.run, moments[position] ?? 0, props.resumedFrom)
			: props.run;
	const states = useMemo(
		() => statesAt(props.served, shownRun, props.xray),
		[props.served, shownRun, props.xray],
	);
	const [laid, setLaid] = useState<{
		layout: GraphLayout;
		picture: GraphPicture;
	} | null>(null);
	/** A layout that failed: the last drawing stays, said so (V4-24). */
	/** The node a hovered or focused task row lights. */
	const [highlighted, setHighlighted] = useState<string | null>(null);
	const [layoutProblem, setLayoutProblem] = useState<string | null>(null);
	useEffect(() => {
		if (!props.served) return;
		let current = true;
		const served = props.served;
		// The picture and its layout fail together, caught: a structure the page cannot draw never empties the pane (V4-24).
		const drawing = Promise.resolve().then(async () => {
			const picture = pictureOf(served, props.run, props.xray);
			return { picture, layout: await layoutOf(picture) };
		});
		drawing.then(
			({ layout, picture }) => {
				if (!current) return;
				setLaid({ layout, picture });
				setLayoutProblem(null);
			},
			(error: unknown) => {
				if (current) setLayoutProblem(String(error));
			},
		);
		return () => {
			current = false;
		};
	}, [props.served, props.run, props.xray]);
	const address = runKey || props.graphId;
	const nodesDrawn = laid
		? laid.layout.nodes.filter((node) => !node.isTerminal).length
		: 0;
	const callsMade = [...nodeCalls.values()].reduce(
		(sum, counts) => sum + counts.calls,
		0,
	);
	return (
		<DevTool
			name="graph"
			className="graph-dev"
			header={{
				title: "Graph",
				sub: "the drawing · the run over time · zoom + − 0",
				cli: `gbench show ${address}`,
			}}
			context={`${address} · ${nodesDrawn} nodes · ${callsMade} calls${props.runTime ? ` · ${props.runTime}` : ""}`}
			placeholder="filter nodes"
		>
			{(filter) => (
				<div
					className="graph-tool"
					data-testid="graph-tool"
					data-component="graph-tool"
				>
					<div className="graph-pane">
						<div className="pane-top">
							<XraySwitch xray={props.xray} onXray={props.onXray} />
							{props.runTime && (
								<span className="run-time" data-testid="graph-run-time">
									{props.runTime}
								</span>
							)}
						</div>
						{/* Where the run is read, above the fold (v4-F13). */}
						{props.run && !props.run.byBench && (
							<p className="note" data-testid="outside-run-note">
								{props.run.endedAt
									? "An outside run: drawn from its history, root only."
									: "An outside run: its nodes come from the server's history, root only, once it ends."}
							</p>
						)}
						{shownRun && <InterruptPanel run={shownRun} />}
						{layoutProblem && (
							<div className="banner" data-testid="layout-problem">
								the graph could not be laid out: {layoutProblem}. The last
								drawing stays.
							</div>
						)}
						{laid && laid.picture.stale.length > 0 && (
							<div className="banner" data-testid="stale-structure">
								structure may be stale: restart your server. This run's{" "}
								{laid.picture.stale.map((id) => (
									<b key={id} className="mono">
										{id}{" "}
									</b>
								))}
								is missing from today's /graph.
							</div>
						)}
						<GraphViewport
							graphId={props.graphId}
							openKey={`${props.graphId}/${runKey}`}
							layout={props.structureProblem ? null : (laid?.layout ?? null)}
							highlighted={highlighted}
						>
							{(zoom) =>
								props.structureProblem ? (
									// Only the structure is missing: the run's history stays readable around it (v2-F19, D6).
									<div className="banner" data-testid="graph-unavailable">
										the graph's structure can't be read now:{" "}
										{props.structureProblem}. The run below is from the records.
									</div>
								) : laid ? (
									<GraphPictureSvg
										layout={laid.layout}
										states={states}
										nodeCalls={nodeCalls}
										zoom={zoom}
										highlighted={highlighted}
										filter={filter}
									/>
								) : (
									<div className="empty">drawing the graph…</div>
								)
							}
						</GraphViewport>
						{props.run && moments.length > 1 && (
							<PlaybackScrubber
								run={props.run}
								moments={moments}
								position={position ?? moments.length - 1}
								onMove={setPosition}
							/>
						)}
					</div>
					{props.run && (
						<div className="graph-side">
							{props.summaryStrip}
							{props.run.tasks.length > 0 && (
								<TaskTimeline
									run={props.run}
									callMs={props.callMs}
									onHighlight={setHighlighted}
								/>
							)}
						</div>
					)}
				</div>
			)}
		</DevTool>
	);
}

/** `xray 0` draws each subgraph as one node, `xray 1` its insides (calls#D36). */
function XraySwitch(props: {
	xray: GraphXray;
	onXray: (xray: GraphXray) => void;
}) {
	return (
		<span className="xray" title="subgraph depth">
			{([0, 1] as const).map((depth) => (
				<button
					type="button"
					key={depth}
					className={props.xray === depth ? "on" : ""}
					aria-pressed={props.xray === depth}
					data-testid={`xray-${depth}`}
					onClick={() => props.onXray(depth)}
				>
					xray {depth}
				</button>
			))}
		</span>
	);
}

/** The panel's words before the node, by the interrupt's kind (c1-F3). */
function interruptWordsOf(kind: RunInterrupt["kind"]): string {
	switch (kind) {
		case "static":
			return "waiting before it runs (static interrupt): ";
		case "dynamic":
			return "interrupted at ";
		default: {
			const unknownKind: never = kind;
			throw new Error(
				`an interrupt of an unknown kind: ${String(unknownKind)}`,
			);
		}
	}
}

function InterruptPanel(props: { run: RunDetail }) {
	const { interrupt } = props.run;
	const line = runResumeLineOf(props.run);
	if (!interrupt || !line || props.run.threadStatus !== "interrupted")
		return null;
	return (
		<div className="wait" data-testid="interrupt-panel">
			<div>
				{interruptWordsOf(interrupt.kind)}
				<b className="mono">{interrupt.node}</b>
			</div>
			{interrupt.payload !== undefined && (
				<pre data-testid="interrupt-payload">
					{JSON.stringify(interrupt.payload, null, 2)}
				</pre>
			)}
			<code className="resume-line" data-testid="resume-line">
				{line}
			</code>
		</div>
	);
}

function GraphPictureSvg(props: {
	nodeCalls: Map<string, NodeCalls>;
	layout: GraphLayout;
	states?: Map<string, string | undefined>;
	zoom: number;
	highlighted: string | null;
	/** The bar's filter: a node whose name does not hold it is dimmed. */
	filter: string;
}) {
	const { layout, zoom } = props;
	const dimmed = (id: string) =>
		props.filter.trim() !== "" &&
		!id.toLowerCase().includes(props.filter.trim().toLowerCase());
	const margin = DRAWING_MARGIN;
	const lit = (id: string) => (props.highlighted === id ? "highlighted" : "");
	return (
		<svg
			className="graph-picture"
			data-testid="graph-picture"
			width={(layout.width + margin * 2) * zoom}
			height={(layout.height + margin * 2) * zoom}
			viewBox={`${-margin} ${-margin} ${layout.width + margin * 2} ${layout.height + margin * 2}`}
			role="img"
			aria-label="the graph"
		>
			<defs>
				<marker
					id="arrow"
					viewBox="0 0 8 8"
					refX="7"
					refY="4"
					markerWidth="7"
					markerHeight="7"
					orient="auto"
				>
					<path d="M0 0L8 4L0 8z" className="arrowhead" />
				</marker>
			</defs>
			{layout.nodes
				.filter((node) => node.isSubgraph)
				.map((node) => (
					<g
						key={node.id}
						className={`subgraph ${(props.states ? props.states.get(node.id) : node.state) ?? ""} ${lit(node.id)}`}
						data-node={node.id}
						opacity={dimmed(node.id) ? 0.25 : undefined}
					>
						<rect
							x={node.x}
							y={node.y}
							width={node.width}
							height={node.height}
							rx={6}
						/>
						<text x={node.x + 10} y={node.y + 18}>
							{node.label}
						</text>
					</g>
				))}
			{layout.edges.map((edge) => (
				<polyline
					key={`${edge.source}-${edge.target}`}
					className={edge.conditional ? "edge cond" : "edge"}
					points={edge.points.map((point) => `${point.x},${point.y}`).join(" ")}
					markerEnd="url(#arrow)"
				/>
			))}
			{layout.nodes
				.filter((node) => !node.isSubgraph)
				.map((node) => (
					<g
						key={node.id}
						className={`node ${node.isTerminal ? "term" : ""} ${(props.states ? props.states.get(node.id) : node.state) ?? ""} ${node.fromRun ? "from-run" : ""} ${lit(node.id)}`}
						data-node={node.id}
						opacity={dimmed(node.id) ? 0.25 : undefined}
						data-state={
							(props.states ? props.states.get(node.id) : node.state) ?? "idle"
						}
					>
						<rect
							x={node.x}
							y={node.y}
							width={node.width}
							height={node.height}
							rx={5}
						/>
						<text
							x={node.x + node.width / 2}
							y={
								node.y +
								node.height / 2 +
								(props.nodeCalls.has(node.id) ? -2 : 4)
							}
							textAnchor="middle"
						>
							{node.isTerminal ? node.label.replaceAll("_", "") : node.label}
							{(props.states ? props.states.get(node.id) : node.state) ===
								"ran" && <tspan className="ran-mark"> ✓</tspan>}
						</text>
						{props.nodeCalls.get(node.id) && (
							<text
								className="node-calls"
								data-testid={`node-calls-${node.id}`}
								x={node.x + node.width / 2}
								y={node.y + node.height / 2 + 13}
								textAnchor="middle"
							>
								{nodeCallsWords(
									props.nodeCalls.get(node.id) ?? { calls: 0, tokens: 0 },
								)}
							</text>
						)}
					</g>
				))}
		</svg>
	);
}

/** A node card's second line (calls#D36). */
interface NodeCalls {
	calls: number;
	tokens: number;
}

const nodeCallsWords = (counts: NodeCalls): string =>
	`${counts.calls} ${counts.calls === 1 ? "call" : "calls"} · ${counts.tokens.toLocaleString()} tok`;

/** Each drawn node's state at the playback's moment; none when the structure cannot be drawn, its layout saying why (V4-24). */
function statesAt(
	served: ServedGraph | null,
	run: RunDetail | undefined,
	xray: GraphXray,
): Map<string, string | undefined> | undefined {
	if (!served || !run) return undefined;
	try {
		return new Map(
			pictureOf(served, run, xray).nodes.map((node) => [node.id, node.state]),
		);
	} catch {
		return undefined;
	}
}
