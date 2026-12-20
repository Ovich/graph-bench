// The graphs are the project's, the servers each checkout's: one graph however many servers give it, up while one does.
import type {
	AgentServerState,
	GraphState,
	InstanceState,
} from "@graph-bench/contracts";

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
