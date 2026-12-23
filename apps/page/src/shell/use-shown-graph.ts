// The graph the page shows and what is read for it: its structure, its run, the run's calls (see-graph#D27, calls#D21).
// Nothing is read while the page shows the Experiments screen: the graph's place is then absent.
import {
	type AgentServerState,
	type GraphState,
	type InstanceState,
	isAppServer,
	isFailedModelCall,
} from "@graph-bench/contracts";
import { useEffect, useMemo, useRef } from "react";
import type { GraphPlace } from "../attention";
import { useRunCalls } from "../calls";
import { useGraphView } from "../graph";
import { runCountedFromRows } from "../runs";
import { serverOfGraph } from "./graphs-once";
import { openingToolOf } from "./opening-tool";
import type { PageTool } from "./page-tools";

export const serverOf = (
	state: InstanceState | null,
	graphId: string,
): AgentServerState | undefined => serverOfGraph(state?.servers ?? [], graphId);

/**
 * Whether the graph's structure is asked of its server: only once the server is known (an app graph has none, a deep link
 * loads before the state) and up. A server down is not asked (V2-5: a failed request on every load); the graph's banner
 * says it, and its coming back changes the structure's key.
 */
export const isStructureAsked = (
	server: AgentServerState | undefined,
	shownGraph: Pick<GraphState, "state"> | undefined,
): boolean =>
	server !== undefined &&
	!isAppServer(server) &&
	(shownGraph?.state ?? "up") === "up";

/** Why the graph is not drawn, or undefined while it is drawn or drawing: never "drawing…" with no structure asked (L-9). */
export function notDrawnOf(graph: {
	isStateRead: boolean;
	server: AgentServerState | undefined;
	shownGraph: Pick<GraphState, "state"> | undefined;
	structureProblem?: string;
}): string | undefined {
	if (!graph.isStateRead) return undefined;
	if (!graph.server) return "The graph is drawn once its server is attached.";
	if (!isStructureAsked(graph.server, graph.shownGraph))
		return "The graph is drawn once its server answers.";
	return (
		graph.structureProblem &&
		`The graph's structure can't be read now: ${graph.structureProblem}.`
	);
}

/** The place's run is still being read: a named run not yet answered, or the graph's runs not yet listed (experience-fixes#D13). */
export function isRunReading(read: {
	isShown: boolean;
	runsRead: boolean;
	listed: readonly string[];
	askedRun: string | undefined;
	/** The run name the last read asked (V2-27): a run named since is still read, never "no run yet". */
	runReadFor: string | undefined;
}): boolean {
	return (
		!read.isShown &&
		(!read.runsRead ||
			read.runReadFor !== read.askedRun ||
			read.listed.some((name) => name === read.askedRun))
	);
}

export function useShownGraph(options: {
	place: GraphPlace | undefined;
	graphs: GraphState[];
	lastState: InstanceState | null;
	liveSeq: number;
	tool: PageTool;
	setTool: (tool: PageTool) => void;
}) {
	const { place, liveSeq, tool, setTool } = options;
	const graphId = place?.graphId;
	const shownGraph = options.graphs.find((graph) => graph.graph_id === graphId);
	const server = graphId ? serverOf(options.lastState, graphId) : undefined;
	const serverUrl = server?.url ?? "";
	const isStateRead = options.lastState !== null;
	// a place that names no run is the newest one's as the human came: the next run joins the list, it does not take over
	const came = useRef<{ place: GraphPlace; run: string }>(undefined);
	const askedRun =
		place?.run ??
		(came.current?.place === place ? came.current?.run : undefined);
	const view = useGraphView(
		graphId,
		askedRun,
		liveSeq,
		// The structure is read again when the graph's server comes back, moves (a re-point) or changes state (v2-F6).
		`${shownGraph?.state ?? ""}|${shownGraph?.since ?? ""}|${serverUrl}`,
		isStructureAsked(server, shownGraph),
	);
	// G-3: a place that names no run is its graph's newest, never the run a read for a named one left held (#application
	// opened from application/r398 while r399 ran kept r398): until a read asking no name answers, none is shown
	const isHeldFromBefore =
		askedRun === undefined && view.runReadFor !== undefined;
	// The run read for another graph is never shown over this one, even for a moment (v2-F20).
	const readRun =
		view.run?.graphId === graphId && !isHeldFromBefore ? view.run : undefined;
	const runName = askedRun ?? readRun?.name;
	useEffect(() => {
		if (place && !place.run && readRun && came.current?.place !== place)
			came.current = { place, run: readRun.name };
	}, [place, readRun]);
	const openedCall = place?.call;
	const calls = useRunCalls(graphId, runName, openedCall, liveSeq);
	// G-5: the header and the Calls page count the run's calls once, from its rows once read
	const shownRun = useMemo(
		() => runCountedFromRows(readRun, calls.rows, calls.rowsRead),
		[readRun, calls.rows, calls.rowsRead],
	);
	const notDrawn = notDrawnOf({
		isStateRead,
		server,
		shownGraph,
		structureProblem: view.structureProblem,
	});
	// A graph newly shown opens on the tool `openingToolOf` names, once per graph, as its run is known (an app run's at
	// once: it needs none); a tool named for it (the hash of the graph the page loaded on, Back's, the human's while the
	// graph waited for its first run, a call opened) is kept where it shows the run.
	const toolDecidedFor = useRef<string>(undefined);
	const toolKeptFor = useRef(graphId);
	const toolWhenShown = useRef(tool);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the tool as the graph was shown, once per graph.
	useEffect(() => {
		toolWhenShown.current = tool;
		if (toolKeptFor.current !== graphId) toolKeptFor.current = undefined;
	}, [graphId]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: decided once per graph, when its run is known.
	useEffect(() => {
		const isAppRun = isAppServer({ url: serverUrl });
		if (!graphId || !isStateRead || (!shownRun && !isAppRun)) return;
		if (toolDecidedFor.current === graphId) return;
		toolDecidedFor.current = graphId;
		const isToolKept =
			toolKeptFor.current === graphId ||
			Boolean(openedCall) ||
			tool !== toolWhenShown.current;
		toolKeptFor.current = undefined;
		const opening = openingToolOf({
			tool,
			isToolKept,
			isAppRun,
			runsOnThread: view.runs.filter(
				(run) => shownRun && run.threadId === shownRun.threadId,
			).length,
			isGraphUp: shownGraph?.state === "up",
		});
		if (opening !== tool) setTool(opening);
	}, [graphId, shownRun?.name, isStateRead]);
	const failedCalls = calls.rows.filter(isFailedModelCall);
	const pickableRuns = place ? view.runs : [];
	// The place's run is still being read: a named run not yet answered, or the graph's runs not yet listed (experience-fixes#D13).
	const runReading = isRunReading({
		isShown: shownRun !== undefined,
		runsRead: view.runsRead,
		listed: view.runs.map((run) => run.name),
		askedRun,
		runReadFor: view.runReadFor,
	});
	// The run is shown but its rows are not read yet: the table's header, no rows (experience-fixes#D13).
	const callsReading = shownRun !== undefined && !calls.rowsRead;
	return {
		/** A place restored (Back, a typed address) names its tool: the graph's own default does not replace it. */
		keepTool: (graph: string) => {
			toolKeptFor.current = graph;
		},
		shownGraph,
		notDrawn,
		serverUrl,
		serverCapture: graphId
			? serverOf(options.lastState, graphId)?.capture
			: undefined,
		view,
		shownRun,
		runName,
		openedCall,
		calls,
		failedCalls,
		pickableRuns,
		runReading,
		callsReading,
	};
}

export type ShownGraph = ReturnType<typeof useShownGraph>;
