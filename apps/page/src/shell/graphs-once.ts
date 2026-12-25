// The graphs are the project's, the servers each checkout's: one graph however many servers give it, up while one does.
import type {
	AgentServerState,
	GraphState,
	InstanceState,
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

export const serverOf = (
	state: InstanceState | null,
	graphId: string,
): AgentServerState | undefined => serverOfGraph(state?.servers ?? [], graphId);

/** Several checkouts: whose servers give a graph, where not all do. */
function servedByOf(
	servers: AgentServerState[],
	graphId: string,
): string | undefined {
	if (!servers.some((server) => server.checkout)) return undefined;
	const giving = servers.filter(({ graphs }) =>
		graphs.some((each) => each.graph_id === graphId && each.state !== "gone"),
	);
	return !giving.length || giving.length === servers.length
		? undefined
		: `served by ${giving.map(({ checkout }) => checkout?.name).join(", ")}`;
}

type CountedRuns = Pick<GraphState, "runCount" | "nestedRunCounts">;

const callsOf = ({ nestedRunCounts = {} }: CountedRuns): number =>
	Object.values(nestedRunCounts).reduce((sum, count) => sum + count, 0);

const isMostlyCalled = (graph: CountedRuns): boolean =>
	callsOf(graph) * 2 > (graph.runCount ?? 0);

/** `280 times called by orders, 8 on its own`; none for a graph no other calls. */
function callersOf(graph: CountedRuns): string | undefined {
	const callers = Object.entries(graph.nestedRunCounts ?? {});
	const [first, ...others] = callers;
	if (!first) return undefined;
	const own = (graph.runCount ?? 0) - callsOf(graph);
	const [caller, count] = first;
	if (own <= 0 && !others.length) return `called by ${caller}`;
	const isCalled = isMostlyCalled(graph);
	const called = [
		`${count} ${isCalled ? "times " : ""}called by ${caller}`,
		...others.map(([other, calls]) => `${calls} by ${other}`),
	];
	return (
		isCalled
			? [...called, ...(own > 0 ? [`${own} on its own`] : [])]
			: [`${own} times on its own`, ...called]
	).join(", ");
}

/** A graph on hover: its runs, who calls it, whose server gives it, an app-captured one's last capture (L-7). */
export function graphFactsOf(
	graph: Pick<
		GraphState,
		| "graph_id"
		| "name"
		| "runCount"
		| "nestedRunCounts"
		| "appRunCount"
		| "lastRunAt"
	>,
	servers: AgentServerState[] = [],
): string {
	return [
		`${graph.name}: ${countOf(graph.runCount ?? 0, "run")}`,
		callersOf(graph),
		servedByOf(servers, graph.graph_id),
		graph.appRunCount &&
			graph.lastRunAt &&
			`last captured ${localTimeOf(graph.lastRunAt)}`,
	]
		.filter(Boolean)
		.join("\n");
}
