// Which graphs the brief says are served now (graph-bench-field-fixes#D1, #D8, #D9; field-fixes-2#D1): a graph is
// served while its server's last check is `up` and that server still lists it; the rest fold into one line per
// server and are never a `next:`.
import { APP_RUNS_URL } from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import type { ServerView } from "./attached-servers";

/** D9: the instance's 1 s watch decides, whatever the server answered before. */
export function isServedNow(server: ServerView): boolean {
	return server.reachability.kind === "up";
}

/** A graph the brief may name as runnable: its server up and still listing it (field-fixes-2#D1). */
export function isGraphServedNow(
	server: ServerView,
	graph: ServerView["graphs"][number],
): boolean {
	return isServedNow(server) && graph.state !== "gone";
}

/** The graph ids a server does not serve now, sorted: the ones its `not served now` line names. */
export function notServedGraphIds(server: ServerView): string[] {
	return server.graphs
		.filter((graph) => !isGraphServedNow(server, graph))
		.map((graph) => graph.graphId)
		.sort();
}

/** D1: `not served now: agent_js, research_js (http://[::1]:2024)`, or nothing when every graph is served. */
export function notServedLine(server: ServerView): string | undefined {
	const graphIds = notServedGraphIds(server);
	return graphIds.length
		? `not served now: ${graphIds.join(", ")} (${server.url})`
		: undefined;
}

/** The graph ids a `next:` may name: a served server's, not gone from it. */
export function servedGraphIds(servers: ServerView[]): string[] {
	return servers
		.flatMap((server) =>
			server.graphs
				.filter((graph) => isGraphServedNow(server, graph))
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
			served: isGraphServedNow(server, graph),
		})),
	}));
}

/** V1-26: `also serves <graph>` and who holds it: a server's address, or the app's runs, never `app:` as one. */
export function alsoServesLine(
	{ graphId, attachedFrom }: { graphId: string; attachedFrom: string },
	url: string,
): string {
	return attachedFrom === APP_RUNS_URL
		? `also serves ${graphId} (held by your app's runs; to attach it from this server: ${gbenchLine("detach", graphId)}, then ${gbenchLine("attach", graphId, url)})`
		: `also serves ${graphId} (attached from ${attachedFrom})`;
}

/** Who holds a graph another attach was refused: a server's address, or the app's runs. */
export const heldByWords = (attachedFrom: string): string =>
	attachedFrom === APP_RUNS_URL
		? "held by your app's runs"
		: `already attached from ${attachedFrom}`;
