// discovery (plan §3, D1, D12, D13): attach a server's graphs by URL, remember each graph's URL in the records,
// and say, tick by tick, whether each server can be reached. Knows nothing of runs.
import {
	AgentServer,
	type GraphDrawing,
	type GraphSchemas,
	type ServerConnection,
} from "@graph-bench/langgraph";
import { type AttachedServers, openDiscovery } from "./attached-servers";

export type {
	AttachedGraph,
	AttachOutcome,
	DiscoveryRecords,
	GraphReachability,
	ServerView,
} from "./attached-servers";
export { AUTH_ENV, DEFAULT_SERVER, SERVER_WATCH_EVERY_MS } from "./consts";
export { aboutAddress, attachVerb, briefVerb } from "./discovery-verbs";
export type { Reachability } from "./reachability";
export { unreachableWords } from "./unreachable-words";

/** The connection to the server a graph is attached from, its auth header included; undefined for an unknown graph. */
function connection(
	discovery: AttachedServers,
	graphId: string,
): ServerConnection | undefined {
	const row = discovery.graphRow(graphId);
	return row ? discovery.connectionTo(row.url) : undefined;
}

async function assistantFor(
	discovery: AttachedServers,
	graphId: string,
): Promise<{ connection: ServerConnection; assistantId: string } | undefined> {
	const server = connection(discovery, graphId);
	if (!server) return undefined;
	const remembered = discovery.assistantOf(graphId);
	if (remembered) return { connection: server, assistantId: remembered };
	const served = await AgentServer.graphs(server);
	const graph = served.find((each) => each.graph_id === graphId);
	return graph
		? { connection: server, assistantId: graph.assistant_id }
		: undefined;
}

/** `/assistants/{id}/graph?xray=1`, live, never stored (PD52). */
async function structure(
	discovery: AttachedServers,
	graphId: string,
): Promise<GraphDrawing | undefined> {
	const found = await assistantFor(discovery, graphId);
	return found
		? AgentServer.graph(found.connection, found.assistantId, { xray: true })
		: undefined;
}

/** `/assistants/{id}/schemas`, live. */
async function schemas(
	discovery: AttachedServers,
	graphId: string,
): Promise<GraphSchemas | undefined> {
	const found = await assistantFor(discovery, graphId);
	return found
		? AgentServer.schemas(found.connection, found.assistantId)
		: undefined;
}

export const Discovery = {
	open: openDiscovery,
	connection,
	structure,
	schemas,
};
export type { AttachedServers };
