// The one run a view that draws one shows, and what is read for it: its graph's structure, the run, its calls (see-graph#D27,
// calls#D21). Nothing is read while no such view is shown: the place is then absent.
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
}) {
	const { place, liveSeq } = options;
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
	const failedCalls = calls.rows.filter(isFailedModelCall);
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
		runReading,
		callsReading,
	};
}

export type ShownGraph = ReturnType<typeof useShownGraph>;
