// The Graph tool (see-graph#D26): the graph as its server draws it, the run's nodes lit, the interrupt and the line that resumes it, the task timeline.
import type { RunDetail } from "@graph-bench/contracts";
import { useEffect, useState } from "react";
import {
	type GraphPicture,
	pictureOf,
	resumeLineOf,
	type ServedGraph,
} from "./graph-drawing";
import { type GraphLayout, layoutOf } from "./graph-layout";
import { TaskTimeline } from "./task-timeline";
import "./graph-tool.css";

export function GraphTool(props: {
	served: ServedGraph | null;
	structureProblem?: string;
	run?: RunDetail;
}) {
	const [laid, setLaid] = useState<{
		layout: GraphLayout;
		picture: GraphPicture;
	} | null>(null);
	useEffect(() => {
		if (!props.served) return;
		let current = true;
		const picture = pictureOf(props.served, props.run);
		layoutOf(picture).then((layout) => {
			if (current) setLaid({ layout, picture });
		});
		return () => {
			current = false;
		};
	}, [props.served, props.run]);
	if (props.structureProblem)
		return (
			<div className="empty" data-testid="graph-unavailable">
				{props.structureProblem}
			</div>
		);
	return (
		<div className="graph-tool" data-testid="graph-tool">
			{props.run && <InterruptPanel run={props.run} />}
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
			{laid ? (
				<GraphPictureSvg layout={laid.layout} />
			) : (
				<div className="empty">drawing the graph…</div>
			)}
			{props.run && props.run.tasks.length > 0 && (
				<TaskTimeline run={props.run} />
			)}
			{props.run && props.run.tasks.length === 0 && !props.run.byBench && (
				<p className="note">
					An outside run: its nodes come from the server's history once it ends.
				</p>
			)}
		</div>
	);
}

function InterruptPanel(props: { run: RunDetail }) {
	const { interrupt } = props.run;
	const line = resumeLineOf(props.run);
	if (!interrupt || !line || props.run.threadStatus !== "interrupted")
		return null;
	return (
		<div className="wait" data-testid="interrupt-panel">
			<div>
				{interrupt.kind === "static"
					? "static interrupt before "
					: "interrupted at "}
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

function GraphPictureSvg(props: { layout: GraphLayout }) {
	const { layout } = props;
	const margin = 12;
	return (
		<svg
			className="graph-picture"
			data-testid="graph-picture"
			width={layout.width + margin * 2}
			height={layout.height + margin * 2}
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
						className={`subgraph ${node.state ?? ""}`}
						data-node={node.id}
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
						className={`node ${node.isTerminal ? "term" : ""} ${node.state ?? ""} ${node.fromRun ? "from-run" : ""}`}
						data-node={node.id}
						data-state={node.state ?? "idle"}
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
							y={node.y + node.height / 2 + 4}
							textAnchor="middle"
						>
							{node.isTerminal ? node.label.replaceAll("_", "") : node.label}
						</text>
					</g>
				))}
		</svg>
	);
}
