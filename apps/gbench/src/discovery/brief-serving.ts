// Which graphs the brief says are served now (graph-bench-field-fixes#D1, #D8, #D9; field-fixes-2#D1): a graph is
// served while its server's last check is `up` and that server still lists it; the rest fold into one line per
// server and are never a `next:`: those an up server no longer lists, or what a server down served when last seen (IS-3).
import { APP_RUNS_URL } from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { localTimeText } from "../lib/local-time";
import { plural } from "../lib/plural";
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

/**
 * field-fixes-2#D1: the graph ids an up server no longer lists, sorted: the ones its `not served now` line names. A server
 * not up names none (IS-3): its graphs are what it served when last seen.
 */
export function notServedGraphIds(server: ServerView): string[] {
	if (!isServedNow(server)) return [];
	return server.graphs
		.filter((graph) => graph.state === "gone")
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

/** When this bench last had an answer from a server not up now, epoch ms; undefined when it never had one. */
function lastAnswerAtOf(server: ServerView): number | undefined {
	const { reachability } = server;
	return (reachability.kind === "reloading" ||
		reachability.kind === "cant-reach") &&
		reachability.lastAnswerAt > 0
		? reachability.lastAnswerAt
		: undefined;
}

/**
 * IS-3: a server not up, its state saying it down, counts what it served when last seen and when, `last seen serving 5
 * graphs (2026-12-22 22:35)`, never calling them not served; nothing for a server up, or one that served none.
 */
export function lastSeenLine(server: ServerView): string | undefined {
	if (isServedNow(server)) return undefined;
	const seen = server.graphs.filter((graph) => graph.state !== "gone").length;
	if (!seen) return undefined;
	const at = lastAnswerAtOf(server);
	return `last seen serving ${plural(seen, "graph")}${at === undefined ? "" : ` (${localTimeText(new Date(at).toISOString())})`}`;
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

/** D8: `--json` keeps every graph, each with `served`; IS-5: a server not up, when it was last seen answering. */
export function withServedFlags(servers: ServerView[]) {
	return servers.map((server) => {
		const lastAnswerAt = lastAnswerAtOf(server);
		return {
			...server,
			...(lastAnswerAt === undefined
				? {}
				: { lastSeenAt: new Date(lastAnswerAt).toISOString() }),
			graphs: server.graphs.map((graph) => ({
				...graph,
				served: isGraphServedNow(server, graph),
			})),
		};
	});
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
