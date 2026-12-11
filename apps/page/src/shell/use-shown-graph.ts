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
import type { GraphPlace, PageAddress } from "../attention";
import { nodeCallsOf, useRunCalls } from "../calls";
import { useGraphView } from "../graph";
import type { PageTool } from "./page-tools";

export const serverOf = (
	state: InstanceState | null,
	graphId: string,
): AgentServerState | undefined =>
	state?.servers.find((server) =>
		server.graphs.some((graph) => graph.graph_id === graphId),
	);

export function useShownGraph(options: {
	place: GraphPlace | undefined;
	graphs: GraphState[];
	lastState: InstanceState | null;
	liveSeq: number;
	tool: PageTool;
	setTool: (tool: PageTool) => void;
	show: (address: PageAddress) => void;
}) {
	const { place, liveSeq, tool, setTool, show } = options;
	const graphId = place?.graphId;
	const shownGraph = options.graphs.find((graph) => graph.graph_id === graphId);
	const server = graphId ? serverOf(options.lastState, graphId) : undefined;
	const serverUrl = server?.url ?? "";
	const view = useGraphView(
		graphId,
		place?.run,
		liveSeq,
		// The structure is read again when the graph's server comes back, moves (a re-point) or changes state (v2-F6).
		`${shownGraph?.state ?? ""}|${shownGraph?.since ?? ""}|${serverUrl}`,
		// Read only once the graph's server is known: an app graph has no structure, and a deep link loads before the state.
		server !== undefined && !isAppServer(server),
	);
	// The run read for another graph is never shown over this one, even for a moment (v2-F20).
	const shownRun = view.run?.graphId === graphId ? view.run : undefined;
	const runName = place?.run ?? shownRun?.name;
	const openedCall = place?.call;
	const calls = useRunCalls(graphId, runName, openedCall, liveSeq);
	// An address naming a call opens it in the Calls tool (calls#D21); one opened from a Cache row opens there (cost-cache#D20).
	// The call the page loaded on keeps the tool the hash names (experience-fixes#D16, v2-F14).
	const callAtLoad = useRef(openedCall);
	// biome-ignore lint/correctness/useExhaustiveDependencies: only a newly named call switches the tool.
	useEffect(() => {
		if (openedCall === callAtLoad.current) return;
		callAtLoad.current = undefined;
		if (openedCall && tool !== "cache") setTool("calls");
	}, [openedCall]);
	// A graph newly shown opens on State when its run's thread has more than one run, on Graph otherwise
	// (graph-bench-state#D11); the graph the page loaded on keeps the tool the hash names.
	// A tool the person picked while the graph waited for its first run is kept: following never changes it.
	const toolChosenFor = useRef(graphId);
	const toolWhenShown = useRef(tool);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the tool as the graph was shown, once per graph.
	useEffect(() => {
		toolWhenShown.current = tool;
	}, [graphId]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: decided once per graph, when its run is known.
	useEffect(() => {
		if (!graphId || !shownRun || toolChosenFor.current === graphId) return;
		toolChosenFor.current = graphId;
		if (openedCall || tool !== toolWhenShown.current) return;
		// app-project#1261: an app run has its calls and nothing a server feeds
		if (isAppServer({ url: serverUrl })) return setTool("calls");
		const onThread = view.runs.filter(
			(run) => run.threadId === shownRun.threadId,
		).length;
		setTool(onThread > 1 ? "state" : "graph");
	}, [graphId, shownRun?.name]);
	const nodeCalls = useMemo(() => nodeCallsOf(calls.rows), [calls.rows]);
	const failedCalls = calls.rows.filter(isFailedModelCall).length;
	const pickableRuns = place ? view.runs : [];
	// The place's run is still being read: a named run not yet answered, or the graph's runs not yet listed (experience-fixes#D13).
	const runReading =
		!shownRun &&
		(!view.runsRead || view.runs.some((run) => run.name === place?.run));
	// The run is shown but its rows are not read yet: the table's header, no rows (experience-fixes#D13).
	const callsReading = shownRun !== undefined && !calls.rowsRead;
	return {
		shownGraph,
		serverUrl,
		serverCapture: graphId
			? serverOf(options.lastState, graphId)?.capture
			: undefined,
		view,
		shownRun,
		runName,
		openedCall,
		calls,
		nodeCalls,
		failedCalls,
		pickableRuns,
		runReading,
		callsReading,
	};
}

export type ShownGraph = ReturnType<typeof useShownGraph>;
