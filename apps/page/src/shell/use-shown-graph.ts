// The graph the page shows and what is read for it: its structure, its run, the run's calls (see-graph#D27, calls#D21).
// Nothing is read while the page shows the Experiments screen: the graph's place is then absent.
import {
	type AgentServerState,
	type GraphState,
	type InstanceState,
	isAppServer,
	isFailedModelCall,
} from "@graph-bench/contracts";
import { useEffect, useRef } from "react";
import type { GraphPlace } from "../attention";
import { useRunCalls } from "../calls";
import { useGraphView } from "../graph";
import { serverOfGraph } from "./graphs-once";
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
	// The run read for another graph is never shown over this one, even for a moment (v2-F20).
	const shownRun = view.run?.graphId === graphId ? view.run : undefined;
	const runName = askedRun ?? shownRun?.name;
	useEffect(() => {
		if (place && !place.run && shownRun && came.current?.place !== place)
			came.current = { place, run: shownRun.name };
	}, [place, shownRun]);
	const openedCall = place?.call;
	const calls = useRunCalls(graphId, runName, openedCall, liveSeq);
	const notDrawn =
		options.lastState && !server
			? "The graph is drawn once its server is attached."
			: view.structureProblem &&
				`The graph's structure can't be read now: ${view.structureProblem}.`;
	// A graph newly shown opens on State when its run's thread has more than one run, on Graph otherwise
	// (graph-bench-state#D11), on Calls while its server draws none; the graph the page loaded on keeps the tool the hash
	// names.
	// A tool the human picked while the graph waited for its first run is kept.
	const toolChosenFor = useRef(graphId);
	const toolWhenShown = useRef(tool);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the tool as the graph was shown, once per graph.
	useEffect(() => {
		toolWhenShown.current = tool;
	}, [graphId]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: decided once per graph, when its run is known.
	useEffect(() => {
		if (!graphId || !shownRun || !isStateRead) return;
		if (toolChosenFor.current === graphId) return;
		toolChosenFor.current = graphId;
		if (openedCall || tool !== toolWhenShown.current) return;
		// app-project#1261: an app run has its calls and nothing a server feeds
		if (isAppServer({ url: serverUrl })) return setTool("calls");
		const onThread = view.runs.filter(
			(run) => run.threadId === shownRun.threadId,
		).length;
		setTool(
			onThread > 1 ? "state" : shownGraph?.state === "up" ? "graph" : "calls",
		);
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
			toolChosenFor.current = graph;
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
