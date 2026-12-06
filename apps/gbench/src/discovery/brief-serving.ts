// Which graphs the brief says are served now (graph-bench-field-fixes#D1, #D8, #D9): a graph is served while its
// server's last check is `up`; the rest fold into one line per server and are never a `next:`.
import type { ServerView } from "./attached-servers";

/** D9: the instance's 1 s watch decides, whatever the server answered before. */
export function isServedNow(server: ServerView): boolean {
	return server.reachability.kind === "up";
}

/** D1: `not served now: agent_js, research_js (http://[::1]:2024)`, or nothing when the server holds no graph. */
export function notServedLine(server: ServerView): string | undefined {
	const graphIds = server.graphs.map((graph) => graph.graphId).sort();
	return graphIds.length
		? `not served now: ${graphIds.join(", ")} (${server.url})`
		: undefined;
}

/** The graph ids a `next:` may name: a served server's, not gone from it. */
export function servedGraphIds(servers: ServerView[]): string[] {
	return servers
		.filter(isServedNow)
		.flatMap((server) =>
			server.graphs
				.filter((graph) => graph.state !== "gone")
				.map((graph) => graph.graphId),
		)
		.sort();
}

/** D8: `--json` keeps every graph, each with `served`. */
export function withServedFlags(servers: ServerView[]) {
	return servers.map((server) => ({
		...server,
		graphs: server.graphs.map((graph) => ({
			...graph,
			served: isServedNow(server) && graph.state !== "gone",
		})),
	}));
}
