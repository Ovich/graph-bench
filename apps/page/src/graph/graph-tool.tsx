// The Graph tool (see-graph#D26): the graph as defined, with what a range's runs come to on each step, or the one run
// picked: its steps lit, its tasks a line a node on its clock, with the playback between them. A node, a line or a bar opens the node: its tasks, what each wrote,
// the model calls it made.
import {
	type CallRow,
	type GraphStructure,
	isFailedModelCall,
	isLiveRow,
	type RangeGraphNode,
	type RangeGraphSum,
	type RunDetail,
	type RunInterrupt,
} from "@graph-bench/contracts";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	callNodeOf,
	linkCalls,
	type NodeCalls,
	nodeCallsOf,
	taskNodeOf,
} from "../calls";
import { countOf } from "../lib/amount-words";
import { type GraphOpened, graphKeyOf, keep, keptAt } from "../lib/kept";
import { ToolPage } from "../lib/tool-page";
import { isAppStartedRun, type RunsPlace, ThreadChip } from "../runs";
import {
	type GraphPicture,
	pictureOf,
	playbackMomentsOf,
	runAtMoment,
	runResumeLineOf,
} from "./graph-drawing";
import { RunFacts, SumFacts } from "./graph-facts";
import { type GraphLayout, layoutOf } from "./graph-layout";
import { DRAWING_MARGIN, GraphViewport } from "./graph-viewport";
import { busyOfNodes, type NodeBusy } from "./node-busy";
import {
	NodeSecondLine,
	NodeSumLines,
	runsOfWords,
	sumLinesOf,
} from "./node-lines";
import { type GraphLinks, NodePane } from "./node-pane";
import { PlaybackScrubber } from "./playback-scrubber";
import {
	drawnNamesOf,
	insideUnseenOf,
	isRecorded,
	stepsInOrder,
	sumOfNode,
} from "./recorded-nodes";
import { StepList } from "./step-list";
import { type StepView, SumPane } from "./sum-pane";
import { TaskTimeline } from "./task-timeline";
import type { GraphXray } from "./use-structure";
import "./graph-tool.css";
import { Loading } from "../lib/loading";
import { FailedMark, RunningMark } from "./node-marks";

export function GraphTool(props: {
	/** The graph shown: its zoom is kept per graph id for the page session. */
	graphId: string;
	served: GraphStructure | null;
	/** Why there is no drawing, in a sentence; the run stays readable. */
	notDrawn?: string;
	/** The run picked, drawn alone; none, the range's runs together. */
	run?: RunDetail;
	/** The run picked, from before it is read. */
	picked?: string;
	/** What the range's runs of the graph come to; none when it did not run in it. */
	sum?: RangeGraphSum;
	place: RunsPlace;
	/** Of those, the ones nothing was kept of that tells of a step. */
	unseen: number;
	/** The steps that made the run's store operations, where its tasks were not recorded: when each first did, NaN unknown. */
	storeStarts: ReadonlyMap<string, number>;
	onOpenIn: (view: StepView, node: string) => void;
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
	// what a link from another view left open of the run; else the step opened stays, from run to run
	const [last, setLast] = useState<GraphOpened>({});
	const key = graphKeyOf(props.graphId, props.picked ?? "");
	const kept = keptAt<GraphOpened>(key) ?? last;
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
	const open = (next: GraphOpened) => {
		const opened = { ...next, call: props.openedCall };
		keep(key, opened);
		setLast(opened);
	};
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
	const sum = props.picked ? undefined : props.sum;
	const sumOf = useCallback(
		(id: string) => sum && sumOfNode(sum, id, props.xray === 0),
		[sum, props.xray],
	);
	// laid out again when a step has another line, not at each figure that moves
	const sumLines =
		sum &&
		JSON.stringify(
			sum.nodes.map(({ node }) => [node, sumLinesOf(sumOf(node))]),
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
		const lines =
			sumLines && new Map(JSON.parse(sumLines) as [string, number][]);
		// The picture and its layout fail together, caught: a structure the page cannot draw never empties the pane (V4-24).
		const drawing = Promise.resolve().then(async () => {
			const picture = pictureOf(served, props.run, props.xray);
			return {
				picture,
				layout: await layoutOf(
					picture,
					roomOf(pane.current),
					lines ? (id) => lines.get(id) ?? 0 : undefined,
				),
			};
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
	}, [props.served, props.run, props.xray, roomKey, sumLines]);
	const busy = useMemo(
		() =>
			shownRun ? busyOfNodes(shownRun, moment) : new Map<string, NodeBusy>(),
		[shownRun, moment],
	);
	const { storeStarts } = props;
	const storeNodes = useMemo(() => [...storeStarts.keys()], [storeStarts]);
	const states = useMemo(
		() =>
			statesAt(
				props.served,
				shownRun,
				props.xray,
				sentBy,
				atEnd ? storeNodes : [],
			),
		[props.served, shownRun, props.xray, sentBy, atEnd, storeNodes],
	);
	const drawnIds = new Set(laid?.layout.nodes.map((node) => node.id));
	const { run } = props;
	const recorded = useMemo(() => {
		if (!run) return sum?.nodes.map(({ node }) => node);
		if (run.byBench || run.tasks.length > 0) return undefined;
		const drawn = laid?.layout.nodes.map(({ id }) => id) ?? [];
		const called = [...nodeCalls.keys()];
		const stored = drawnNamesOf(storeNodes, [
			...new Set([...drawn, ...called]),
		]);
		return stepsInOrder(called, stored, (step) => {
			const store = storeStarts.get(storeNodes[stored.indexOf(step)] ?? "");
			const known = [nodeCalls.get(step)?.startMs, store].filter((ms) => ms);
			return known.length > 0 ? Math.min(...(known as number[])) : undefined;
		});
	}, [run, storeStarts, storeNodes, sum, nodeCalls, laid]);
	const isInsideUnseen = useMemo(() => run && insideUnseenOf(run), [run]);
	/** Drawn faint: a step that may have run, for all that was recorded. */
	const isUnseen = (id: string): boolean => {
		const seen =
			recorded ??
			(isInsideUnseen?.(id)
				? [...nodeCalls.keys(), ...drawnNamesOf(storeNodes, [...drawnIds])]
				: undefined);
		return seen !== undefined && !isRecorded(id, seen);
	};
	/** The node as the drawing has it: a closed subgraph stands for what is inside. */
	const drawnOf = (id: string) => {
		const parts = id.split(":");
		while (parts.length > 1 && !drawnIds.has(parts.join(":"))) parts.pop();
		return parts.join(":");
	};
	const lanes = recorded ?? [
		...new Set(
			(props.run?.tasks ?? [])
				.filter((task) => props.xray === 1 || !task.namespace)
				.map(taskNodeOf),
		),
	];
	const openedTasks = props.run?.tasks.filter(
		(task) => taskNodeOf(task) === opened.node,
	);
	return (
		<ToolPage
			name="graph"
			placeholder="Filter steps"
			facts={
				shownRun ? (
					<RunFacts
						run={shownRun}
						busy={busy}
						nodeCalls={nodeCalls}
						recorded={recorded}
						isUnseen={isUnseen}
						laid={laid?.layout}
						failedCalls={failedCalls}
						onOpen={open}
					/>
				) : (
					!props.picked && (
						<SumFacts
							sum={sum}
							unseen={props.unseen}
							served={props.served}
							laid={laid?.layout}
							onOpen={open}
						/>
					)
				)
			}
			extra={<ThreadChip place={props.place} />}
			items={() => lanes}
			keyOf={(node) => node}
			opened={(props.run && links) || sum ? opened.node : undefined}
			onOpen={(node) => open(node === undefined ? {} : { node })}
			pane={{
				label: "the step opened",
				short: true,
				title: (node) => (
					<>
						<span>{node.split(":").join(" › ")}</span>
						{sum ? (
							<small>
								{runsOfWords(sumOf(node)?.runs ?? 0, sum.runs)} runs
							</small>
						) : (
							!recorded && (
								<small>{countOf(openedTasks?.length ?? 0, "task")}</small>
							)
						)}
					</>
				),
				body: (node) =>
					props.run && links ? (
						<NodePane
							run={props.run}
							node={node}
							opened={opened}
							links={links}
							to={props.to}
							pickedCall={props.openedCall}
							liveSeq={props.liveSeq}
							calls={
								recorded || isInsideUnseen?.(node)
									? calls.filter((row) =>
											props.notDrawn
												? isRecorded(node, [callNodeOf(row)])
												: drawnOf(callNodeOf(row)) === node,
										)
									: undefined
							}
						/>
					) : sum ? (
						<SumPane sum={sum} node={sumOf(node)} onOpenIn={props.onOpenIn} />
					) : null,
			}}
		>
			{(_shown, filter) => (
				<div
					className={props.notDrawn ? "graph-body undrawn" : "graph-body"}
					data-component="graph-tool"
				>
					<div className="graph-pane" ref={pane}>
						{/* Where the run is read, above the fold (v4-F13). */}
						{props.run &&
							!props.run.byBench &&
							!isAppStartedRun(props.run) &&
							!recorded && (
								<p className="note" data-testid="outside-run-note">
									{props.run.endedAt
										? "An outside run: drawn from its history, root only."
										: "An outside run: its steps come from the server's history, root only, once it ends."}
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
								is missing from its definition.
							</div>
						)}
						{props.notDrawn ? (
							// Only the structure is missing: what was recorded stays readable (v2-F19, D6).
							<div className="step-list">
								<div className="banner" data-testid="graph-unavailable">
									{props.notDrawn}
								</div>
								{/* a run's tasks, under it, are its steps in lines */}
								{!props.run?.tasks.length && (
									<StepList
										nodes={lanes}
										sum={sum}
										calls={nodeCalls}
										opened={opened.node}
										onOpen={(node) => open(node ? { node } : {})}
									/>
								)}
							</div>
						) : (
							<>
								<div className="pane-top">
									<XraySwitch xray={props.xray} onXray={props.onXray} />
								</div>
								<GraphViewport
									graphId={props.graphId}
									openKey={`${props.graphId}/${runKey}/${sum ? "sum" : ""}`}
									layout={laid?.layout ?? null}
									highlighted={highlighted}
									roomOf={() => roomOf(pane.current)}
								>
									{(zoom) =>
										laid ? (
											<GraphPictureSvg
												layout={laid.layout}
												states={states}
												nodeCalls={nodeCalls}
												busy={busy}
												sum={sum && { of: sum.runs, at: sumOf }}
												isUnseen={isUnseen}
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
											<Loading what="drawing the graph…" long={false} />
										)
									}
								</GraphViewport>
							</>
						)}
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
			)}
		</ToolPage>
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
		height:
			tool.clientHeight *
				(beside || !tool.querySelector(".graph-side") ? 1 : DRAWING_SHARE) -
			around,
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
			title="subgraphs: each as one step, or with its insides"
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

export function GraphPictureSvg(props: {
	nodeCalls: Map<string, NodeCalls>;
	/** How long each node ran, and what part of the run that is. */
	busy: Map<string, NodeBusy>;
	/** With no run picked: what the range's runs come to in a step. */
	sum?: { of: number; at: (id: string) => RangeGraphNode | undefined };
	/** A step that may have run though nothing of it was recorded: drawn faint. */
	isUnseen?: (id: string) => boolean;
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
	const { sum, isUnseen } = props;
	const opacityOf = (node: GraphLayout["nodes"][number]) =>
		dimmed(node.id)
			? 0.25
			: !node.isTerminal && isUnseen?.(node.id)
				? 0.45
				: undefined;
	const margin = DRAWING_MARGIN;
	/** A node's run state: the scrubbed moment's when given, else the drawing's. */
	const stateOf = (node: GraphLayout["nodes"][number]) =>
		props.states ? props.states.get(node.id) : node.state;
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
						className={`subgraph ${stateOf(node) ?? ""} ${lit(node.id)}`}
						data-node={node.id}
						opacity={opacityOf(node)}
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
							{stateOf(node) === "ran" && (
								<tspan className="ran-mark"> ✓</tspan>
							)}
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
						className={`node ${node.isTerminal ? "term" : ""} ${stateOf(node) ?? ""} ${node.fromRun ? "from-run" : ""} ${lit(node.id)}`}
						data-node={node.id}
						opacity={opacityOf(node)}
						onClick={node.isTerminal ? undefined : () => props.onPick(node.id)}
						data-state={stateOf(node) ?? "idle"}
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
								(sum
									? NAME_UP[sumLinesOf(sum.at(node.id))]
									: props.nodeCalls.has(node.id) || props.busy.has(node.id)
										? -2
										: 4)
							}
							textAnchor="middle"
						>
							{node.isTerminal ? node.label.replaceAll("_", "") : node.label}
							{stateOf(node) === "ran" && (
								<tspan className="ran-mark"> ✓</tspan>
							)}
						</text>
						{sum ? (
							<NodeSum node={node} sum={sum} />
						) : (
							<NodeSecondLine
								node={node}
								calls={props.nodeCalls.get(node.id)}
								busy={props.busy.get(node.id)}
							/>
						)}
						<FailedMark node={node} calls={failedIn(node.id)} />
						{stateOf(node) === "running" && <RunningMark node={node} />}
					</g>
				))}
		</svg>
	);
}

/** How far a name goes up for the lines under it. */
const NAME_UP = [4, -2, -11] as const;

function NodeSum(props: {
	node: GraphLayout["nodes"][number];
	sum: { of: number; at: (id: string) => RangeGraphNode | undefined };
}) {
	const own = props.sum.at(props.node.id);
	return own && <NodeSumLines node={props.node} sum={own} of={props.sum.of} />;
}

/** Each drawn node's state at the playback's moment; none when the structure cannot be drawn, its layout saying why (V4-24). */
function statesAt(
	served: GraphStructure | null,
	run: RunDetail | undefined,
	xray: GraphXray,
	calls: CallRow[],
	storeNodes: string[],
): Map<string, string | undefined> | undefined {
	if (!served || !run) return undefined;
	try {
		const callsIn = (id: string) =>
			calls.filter((row) => `${callNodeOf(row)}:`.startsWith(`${id}:`));
		const { nodes } = pictureOf(served, run, xray);
		const stored = drawnNamesOf(
			storeNodes,
			nodes.map(({ id }) => id),
		);
		// a call or a store operation tells that a step ran where no task of it was recorded
		return new Map(
			nodes.map(({ id, state }) => {
				const made = state ? [] : callsIn(id);
				return [
					id,
					state ??
						(made.length === 0
							? isRecorded(id, stored)
								? "ran"
								: undefined
							: !run.endedAt && made.some(isLiveRow)
								? "running"
								: "ran"),
				];
			}),
		);
	} catch {
		return undefined;
	}
}
