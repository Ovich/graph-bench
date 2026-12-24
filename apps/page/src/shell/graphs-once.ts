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

/**
 * The left menu's graphs (runs-cases-waves#D21): those that ran on their own most of the time, those other graphs called,
 * each most runs first and once; those neither a server up serves nor the app ran (L-7), apart. None available, all are
 * in sight: that no server runs is the sources' to say.
 */
export function graphMenuOf(
	servers: AgentServerState[],
	notAttached: GraphState[],
): { own: GraphState[]; called: GraphState[]; notAvailable: GraphState[] } {
	const served = new Set(
		servers
			.filter((server) => server.up)
			.flatMap(({ graphs }) =>
				graphs.filter(({ state }) => state !== "gone").map((g) => g.graph_id),
			),
	);
	const isAvailable = ({ graph_id, appRunCount = 0 }: GraphState) =>
		served.has(graph_id) || appRunCount > 0;
	const all = [
		...graphsOnce(servers),
		...notAttached.filter((graph) => !served.has(graph.graph_id)),
	].sort((one, other) => (other.runCount ?? 0) - (one.runCount ?? 0));
	const available = all.filter(isAvailable);
	const listed = available.length ? available : all;
	return {
		own: listed.filter((graph) => !isMostlyCalled(graph)),
		called: listed.filter(isMostlyCalled),
		notAvailable: all.filter((graph) => !listed.includes(graph)),
	};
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

/** A graph in the menu, on hover: its runs, who calls it, an app-captured one's last capture (L-7). */
export function graphFactsOf(
	graph: Pick<
		GraphState,
		"name" | "runCount" | "nestedRunCounts" | "appRunCount" | "lastRunAt"
	>,
): string {
	return [
		`${graph.name}: ${countOf(graph.runCount ?? 0, "run")}`,
		callersOf(graph),
		graph.appRunCount &&
			graph.lastRunAt &&
			`last captured ${localTimeOf(graph.lastRunAt)}`,
	]
		.filter(Boolean)
		.join("\n");
}
