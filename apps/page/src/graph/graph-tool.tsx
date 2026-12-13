// The Graph tool (see-graph#D26): the graph as its server draws it with the run's nodes lit, and the run's tasks a line a
// node on its clock, with the playback between them. A node, a line or a bar opens the node: its tasks, what each wrote,
// the model calls it made.
import {
	type CallRow,
	isFailedModelCall,
	type RunDetail,
	type RunInterrupt,
} from "@graph-bench/contracts";
import { useEffect, useMemo, useRef, useState } from "react";
import { type NodeCalls, nodeCallsOf } from "../calls";
import { countOf } from "../lib/amount-words";
import { clockWords } from "../lib/clock";
import { DevTool } from "../lib/dev-tool";
import { type GraphOpened, graphKeyOf, useKept } from "../lib/kept";
import { Fact, InspectorHead, Split } from "../lib/pane";
import {
	drawingIdOf,
	type GraphPicture,
	pictureOf,
	playbackMomentsOf,
	runAtMoment,
	runResumeLineOf,
	type ServedGraph,
} from "./graph-drawing";
import { type GraphLayout, layoutOf } from "./graph-layout";
import { DRAWING_MARGIN, GraphViewport } from "./graph-viewport";
import { busyOfNodes, type NodeBusy } from "./node-busy";
import { type GraphLinks, NodePane } from "./node-pane";
import { PlaybackScrubber } from "./playback-scrubber";
import { callNodeOf, linkCalls } from "./task-calls";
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
	xray: GraphXray;
	onXray: (xray: GraphXray) => void;
	/** The run's rows: each node's calls, and each task's. */
	calls: CallRow[];
	/** The model call opened on the pages that list calls: it is marked here, in its task. */
	openedCall?: string;
	to: GraphLinks;
	liveSeq: number;
}) {
	const { calls } = props;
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
	const pane = useRef<HTMLDivElement>(null);
	/** Changes when the room does, by enough to lay the drawing out again. */
	const [roomKey, setRoomKey] = useState("");
	useEffect(() => {
		const tool = pane.current?.parentElement;
		if (!tool) return;
		const resized = new ResizeObserver(() =>
			setRoomKey(
				[tool.clientWidth, tool.clientHeight]
					.map((each) => Math.round(each / 120))
					.join("x"),
			),
		);
		resized.observe(tool);
		return () => resized.disconnect();
	}, []);
	const moment = atEnd ? undefined : moments[position];
	const links = useMemo(
		() => (props.run ? linkCalls(props.run, calls) : undefined),
		[props.run, calls],
	);
	const [kept, setKept] = useKept<GraphOpened>(
		graphKeyOf(props.graphId, props.run?.name ?? ""),
		() => ({}),
	);
	// a call opened since: its own node and, when only one can have made it, its task
	const opened = useMemo((): GraphOpened => {
		if (!props.openedCall || kept.call === props.openedCall) return kept;
		const row = calls.find((each) => each.number === props.openedCall);
		if (!row) return kept;
		const made = links?.tasksOf.get(props.openedCall) ?? [];
		return {
			node: callNodeOf(row),
			...(made.length === 1 ? { task: made[0]?.taskId } : {}),
		};
	}, [kept, props.openedCall, calls, links]);
	const open = (next: GraphOpened) =>
		setKept({ ...next, call: props.openedCall });
	const sentBy = useMemo(
		() =>
			moment === undefined
				? calls
				: calls.filter(
						(row) => !row.sentAt || Date.parse(row.sentAt) <= moment,
					),
		[calls, moment],
	);
	const nodeCalls = useMemo(() => nodeCallsOf(sentBy), [sentBy]);
	const failedCalls = useMemo(
		() =>
			sentBy
				.filter(isFailedModelCall)
				.filter(
					(row) =>
						moment === undefined ||
						!row.sentAt ||
						Date.parse(row.sentAt) + (row.tookMs ?? 0) <= moment,
				),
		[sentBy, moment],
	);
	const [laid, setLaid] = useState<{
		layout: GraphLayout;
		picture: GraphPicture;
	} | null>(null);
	/** The node a hovered or focused task row lights. */
	const [highlighted, setHighlighted] = useState<string | null>(null);
	/** A layout that failed: the last drawing stays, said so (V4-24). */
	const [layoutProblem, setLayoutProblem] = useState<string | null>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: another room asks for the layout again.
	useEffect(() => {
		if (!props.served) return;
		let current = true;
		const served = props.served;
		// The picture and its layout fail together, caught: a structure the page cannot draw never empties the pane (V4-24).
		const drawing = Promise.resolve().then(async () => {
			const picture = pictureOf(served, props.run, props.xray);
			return { picture, layout: await layoutOf(picture, roomOf(pane.current)) };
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
	}, [props.served, props.run, props.xray, roomKey]);
	const address = runKey || props.graphId;
	const busy = useMemo(
		() =>
			shownRun ? busyOfNodes(shownRun, moment) : new Map<string, NodeBusy>(),
		[shownRun, moment],
	);
	const drawnIds = new Set(laid?.layout.nodes.map((node) => node.id));
	/** The node as the drawing has it: a closed subgraph stands for what is inside. */
	const drawnOf = (id: string) => {
		const parts = id.split(":");
		while (parts.length > 1 && !drawnIds.has(parts.join(":"))) parts.pop();
		return parts.join(":");
	};
	const lanes = [
		...new Set(
			(props.run?.tasks ?? [])
				.filter((task) => props.xray === 1 || !task.namespace)
				.map(drawingIdOf),
		),
	];
	const place = opened.node ? lanes.indexOf(opened.node) : -1;
	const openAt = (index: number) => {
		const next = place < 0 ? undefined : lanes[index];
		return next ? () => open({ node: next }) : undefined;
	};
	const openedTasks = props.run?.tasks.filter(
		(task) => drawingIdOf(task) === opened.node,
	);
	return (
		<DevTool
			name="graph"
			className="graph-dev fill"
			context={address}
			followsKeys={opened.node !== undefined}
			facts={
				<GraphFacts
					run={shownRun}
					busy={busy}
					laid={laid?.layout}
					failedCalls={failedCalls}
					onOpen={open}
				/>
			}
			placeholder="Filter nodes"
		>
			{(filter) => (
				<Split
					label="the node opened"
					inspectorKey={opened.node}
					onClose={() => open({})}
					inspector={
						opened.node !== undefined && props.run && links ? (
							<>
								<InspectorHead
									title={
										<>
											<span>{opened.node.split(":").join(" › ")}</span>
											<small>{countOf(openedTasks?.length ?? 0, "task")}</small>
										</>
									}
									onPrevious={openAt(place - 1)}
									onNext={openAt(place + 1)}
									onClose={() => open({})}
								/>
								<NodePane
									run={props.run}
									node={opened.node}
									opened={opened}
									links={links}
									to={props.to}
									pickedCall={props.openedCall}
									liveSeq={props.liveSeq}
								/>
							</>
						) : undefined
					}
				>
					<div
						className="graph-tool"
						data-testid="graph-tool"
						data-component="graph-tool"
					>
						<div className="graph-pane" ref={pane}>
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
							{!props.structureProblem && (
								<div className="pane-top">
									<XraySwitch xray={props.xray} onXray={props.onXray} />
								</div>
							)}
							<GraphViewport
								graphId={props.graphId}
								openKey={`${props.graphId}/${runKey}`}
								layout={props.structureProblem ? null : (laid?.layout ?? null)}
								highlighted={highlighted}
								roomOf={() => roomOf(pane.current)}
							>
								{(zoom) =>
									props.structureProblem ? (
										// Only the structure is missing: the run's history stays readable around it (v2-F19, D6).
										<div className="banner" data-testid="graph-unavailable">
											the graph's structure can't be read now:{" "}
											{props.structureProblem}. The run below is from the
											records.
										</div>
									) : laid ? (
										<GraphPictureSvg
											layout={laid.layout}
											states={states}
											nodeCalls={nodeCalls}
											busy={busy}
											failedCalls={failedCalls}
											zoom={zoom}
											highlighted={highlighted}
											picked={opened.node && drawnOf(opened.node)}
											onPick={(node) =>
												open(
													opened.node && drawnOf(opened.node) === node
														? {}
														: { node },
												)
											}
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
						{props.run && links && props.run.tasks.length > 0 && (
							<div className="graph-side">
								<TaskTimeline
									run={props.run}
									links={links}
									failedCalls={failedCalls}
									closed={props.xray === 0}
									momentMs={
										moment === undefined
											? undefined
											: Math.max(0, moment - Date.parse(props.run.startedAt))
									}
									opened={opened}
									onOpen={open}
									onHighlight={setHighlighted}
								/>
							</div>
						)}
					</div>
				</Split>
			)}
		</DevTool>
	);
}

/** The most of the page's height the drawing takes when the tasks stand under it. */
const DRAWING_SHARE = 0.56;

/** The room the drawing has: its pane, less what stands around it; under it stand the tasks, unless they are beside it. */
function roomOf(pane: HTMLElement | null) {
	const tool = pane?.parentElement;
	if (!pane || !tool) return null;
	const around = [...pane.children]
		.filter((each) => !each.classList.contains("graph-view"))
		.reduce((sum, each) => sum + (each as HTMLElement).offsetHeight, 22);
	const beside = pane.offsetWidth < tool.offsetWidth - 40;
	return {
		width: pane.clientWidth - 40,
		height: tool.clientHeight * (beside ? 1 : DRAWING_SHARE) - around,
	};
}

/** `xray 0` draws each subgraph as one node, `xray 1` its insides (calls#D36). */
function XraySwitch(props: {
	xray: GraphXray;
	onXray: (xray: GraphXray) => void;
}) {
	return (
		<span
			className="xray"
			title="subgraphs: each as one node, or with its insides"
		>
			<em>subgraphs</em>
			{([0, 1] as const).map((depth) => (
				<button
					type="button"
					key={depth}
					className={props.xray === depth ? "on" : ""}
					aria-pressed={props.xray === depth}
					data-testid={`xray-${depth}`}
					onClick={() => props.onXray(depth)}
				>
					{depth === 0 ? "closed" : "open"}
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
	/** How long each node ran, and what part of the run that is. */
	busy: Map<string, NodeBusy>;
	layout: GraphLayout;
	states?: Map<string, string | undefined>;
	zoom: number;
	highlighted: string | null;
	failedCalls: CallRow[];
	/** The node opened, as drawn. */
	picked?: string;
	onPick: (node: string) => void;
	/** The bar's filter: a node whose name does not hold it is dimmed. */
	filter: string;
}) {
	const { layout, zoom } = props;
	const dimmed = (id: string) =>
		props.filter.trim() !== "" &&
		!id.toLowerCase().includes(props.filter.trim().toLowerCase());
	const margin = DRAWING_MARGIN;
	const lit = (id: string) =>
		`${props.highlighted === id ? "highlighted" : ""}${props.picked === id ? " picked" : ""}`;
	const hasBox = new Set(
		layout.nodes.filter((node) => node.isSubgraph).map((node) => node.id),
	);
	/** A node's failed calls; a closed subgraph has those of what is inside. */
	const failedIn = (id: string) =>
		props.failedCalls.filter((call) => {
			const node = callNodeOf(call);
			return node === id || (!hasBox.has(id) && node.startsWith(`${id}:`));
		});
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
					// biome-ignore lint/a11y/noStaticElementInteractions: a drawn node; the keyboard reaches a node through the list
					<g
						key={node.id}
						className={`node ${node.isTerminal ? "term" : ""} ${(props.states ? props.states.get(node.id) : node.state) ?? ""} ${node.fromRun ? "from-run" : ""} ${lit(node.id)}`}
						data-node={node.id}
						opacity={dimmed(node.id) ? 0.25 : undefined}
						onClick={node.isTerminal ? undefined : () => props.onPick(node.id)}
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
								(props.nodeCalls.has(node.id) || props.busy.has(node.id)
									? -2
									: 4)
							}
							textAnchor="middle"
						>
							{node.isTerminal ? node.label.replaceAll("_", "") : node.label}
							{(props.states ? props.states.get(node.id) : node.state) ===
								"ran" && <tspan className="ran-mark"> ✓</tspan>}
						</text>
						<NodeSecondLine
							node={node}
							calls={props.nodeCalls.get(node.id)}
							busy={props.busy.get(node.id)}
						/>
						<FailedMark node={node} calls={failedIn(node.id)} />
					</g>
				))}
		</svg>
	);
}

/** How many of a node's model calls failed, at its corner, whether or not the node went on. */
function FailedMark(props: {
	node: GraphLayout["nodes"][number];
	calls: CallRow[];
}) {
	const { node, calls } = props;
	if (calls.length === 0) return null;
	return (
		<g className="failmark" data-testid={`node-failed-${node.id}`}>
			<title>
				{calls
					.map((call) => `call ${call.number} failed: ${call.error}`)
					.join("\n")}
			</title>
			<rect
				x={node.x + node.width - 54}
				y={node.y - 8}
				width={48}
				height={16}
				rx={8}
			/>
			<text x={node.x + node.width - 30} y={node.y + 4} textAnchor="middle">
				{calls.length} failed
			</text>
		</g>
	);
}

/** Under a node's name: how often it ran and how long it was at work; along its foot, that time as a part of the run's. */
function NodeSecondLine(props: {
	node: GraphLayout["nodes"][number];
	calls?: NodeCalls;
	busy?: NodeBusy;
}) {
	const { node, calls, busy } = props;
	if (!calls && !busy) return null;
	const words = [
		busy && busy.tasks > 1 && `×${busy.tasks}`,
		busy && clockWords(busy.busyMs),
		!busy && calls && countOf(calls.calls, "call"),
	]
		.filter(Boolean)
		.join("  ");
	const room = node.width - 2;
	return (
		<>
			<title>
				{[
					busy &&
						`${countOf(busy.tasks, "task")}, at work ${clockWords(busy.busyMs)} of the run's ${clockWords(busy.runMs)}`,
					calls &&
						`${countOf(calls.calls, "call")}, ${calls.tokens.toLocaleString("en-US")} tokens`,
				]
					.filter(Boolean)
					.join("\n")}
			</title>
			<text
				className="node-calls"
				data-testid={`node-calls-${node.id}`}
				x={node.x + node.width / 2}
				y={node.y + node.height / 2 + 13}
				textAnchor="middle"
			>
				{words}
			</text>
			{busy && (
				<rect
					className="node-busy"
					x={node.x + 1}
					y={node.y + node.height - 4}
					width={Math.max(2, room * Math.min(1, busy.busyMs / busy.runMs))}
					height={3}
					rx={1}
				/>
			)}
		</>
	);
}

/** Where the run is or ended, what failed, which node took the most time. */
function GraphFacts(props: {
	run?: RunDetail;
	busy: Map<string, NodeBusy>;
	laid?: GraphLayout;
	failedCalls: CallRow[];
	onOpen: (opened: GraphOpened) => void;
}) {
	const { run, busy, failedCalls } = props;
	const nodes = props.laid?.nodes.filter(
		(node) => !node.isTerminal && !node.isSubgraph,
	);
	const drawn = nodes?.length;
	const ran = nodes?.filter((node) => busy.has(node.id)).length;
	if (!run)
		return (
			<Fact lead value={drawn ?? "…"} label={drawn === 1 ? "node" : "nodes"} />
		);
	const failed = run.tasks.filter((task) => task.error);
	const running = run.endedAt
		? []
		: run.tasks.filter((task) => !task.endedAt && !task.error);
	// among the nodes as they are drawn: a closed subgraph is one of them
	const most = (nodes ?? [])
		.flatMap((node) => {
			const each = busy.get(node.id);
			return each ? [{ id: node.id, each }] : [];
		})
		.sort((a, b) => b.each.busyMs - a.each.busyMs)[0];
	const [firstFailed] = failedCalls;
	return (
		<>
			{nodes && (
				<Fact
					lead
					value={ran ?? 0}
					label={`of ${drawn} ${drawn === 1 ? "node" : "nodes"} ${running.length > 0 ? "started" : "ran"}`}
				/>
			)}
			{running.length > 0 && (
				<Fact
					value={[...new Set(running.map((task) => task.node))].join(", ")}
					label="running now"
				/>
			)}
			{run.interrupt && run.threadStatus === "interrupted" && (
				<Fact
					value={run.interrupt.node}
					label="waits for an answer"
					tone="warn"
				/>
			)}
			{failed.length > 0 && (
				<Fact
					value={[...new Set(failed.map((task) => task.node))].join(", ")}
					label={failed.length === 1 ? "failed" : "failed, its tasks"}
					tone="err"
					title={failed[0]?.error}
				/>
			)}
			{firstFailed && (
				<span className="fact err">
					<button
						type="button"
						onClick={() => props.onOpen({ node: callNodeOf(firstFailed) })}
					>
						{countOf(failedCalls.length, "failed call")}
					</button>
				</span>
			)}
			{most && (ran ?? 0) > 1 && (
				<Fact
					value={most.id.split(":").join(" › ")}
					label={`at work the longest, ${clockWords(most.each.busyMs)}`}
				/>
			)}
			<Fact
				value={run.tasks.length}
				label={run.tasks.length === 1 ? "task" : "tasks"}
			/>
		</>
	);
}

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
