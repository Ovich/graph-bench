// The graphs are the project's, the servers each checkout's: one graph however many servers give it, up while one does.
import {
	type AgentServerState,
	APP_RUNS_URL,
	type GraphState,
	type InstanceState,
	isAppServer,
} from "@graph-bench/contracts";
import { countOf } from "../lib/amount-words";
import { localTimeOf } from "../lib/local-time";

export function graphsOnce(servers: AgentServerState[]): GraphState[] {
	const held = new Map<string, GraphState>();
	for (const graph of servers.flatMap((server) => server.graphs)) {
		const known = held.get(graph.graph_id);
		if (!known || (graph.state === "up" && known.state !== "up"))
			held.set(graph.graph_id, graph);
	}
	return [...held.values()];
}

/** Every graph the page can show: those the servers give, then those that only their recorded runs tell of. */
export const graphsShown = (state: InstanceState | null): GraphState[] =>
	state ? [...graphsOnce(state.servers), ...state.notAttached] : [];

/** The server a graph is read from: the one that has it as `graphsOnce` says it. */
export function serverOfGraph(
	servers: AgentServerState[],
	graphId: string,
): AgentServerState | undefined {
	const once = graphsOnce(servers).find((each) => each.graph_id === graphId);
	return servers.find((each) => once && each.graphs.includes(once));
}

/** L-7: a graph the app captured runs of, while no server serves it: the app's in the menu. */
const isTheAppsNow = (graph: GraphState, server?: AgentServerState): boolean =>
	(graph.appRunCount ?? 0) > 0 && !server?.up;

/**
 * The menu's groups (L-7): the app first, holding its own graphs and those it captured runs of that no server serves
 * now (in the app's state, as the bench gives it); then the servers up, then those down; what is left, not attached.
 */
export function menuGroupsOf(
	servers: AgentServerState[],
	notAttached: GraphState[],
): { servers: AgentServerState[]; notAttached: GraphState[] } {
	const others = servers.filter((server) => !isAppServer(server));
	const moved = [
		...others.flatMap((server) =>
			server.graphs.filter((graph) => isTheAppsNow(graph, server)),
		),
		...notAttached.filter((graph) => isTheAppsNow(graph)),
	];
	if (moved.length === 0) return { servers, notAttached };
	const app = servers.find(isAppServer);
	const theApp: AgentServerState = {
		url: APP_RUNS_URL,
		language: app?.language ?? others[0]?.language ?? "js",
		up: true,
		state: "up",
		graphs: [...(app?.graphs ?? []), ...moved],
	};
	const left = others.map((server) => ({
		...server,
		graphs: server.graphs.filter((graph) => !moved.includes(graph)),
	}));
	return {
		servers: [
			theApp,
			...left.filter((server) => server.up),
			...left.filter((server) => !server.up),
		],
		notAttached: notAttached.filter((graph) => !moved.includes(graph)),
	};
}

/** A graph's run count in the menu's words, those nested in another graph's run said by that graph; an app-captured
 * graph's last capture. */
export function runCountWordsOf(
	graph: Pick<
		GraphState,
		"runCount" | "nestedRunCounts" | "appRunCount" | "lastRunAt"
	>,
): string {
	const nested = Object.entries(graph.nestedRunCounts ?? {}).map(
		([inGraph, count], index) =>
			`${count}${index === 0 ? " nested" : ""} in ${inGraph}`,
	);
	return [
		countOf(graph.runCount ?? 0, "run"),
		...(nested.length ? [nested.join(", ")] : []),
		// L-7: an app-captured graph's freshness is its last capture
		...(graph.appRunCount && graph.lastRunAt
			? [`last captured ${localTimeOf(graph.lastRunAt)}`]
			: []),
	].join(" · ");
}
