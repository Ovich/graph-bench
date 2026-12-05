// discovery (plan §3, D1, D12, D13): attach a server's graphs by URL, remember each graph's URL in the records,
// and say, tick by tick, whether each server can be reached. Knows nothing of runs.
import {
	AgentServer,
	type GraphDrawing,
	type GraphSchemas,
	type ServerConnection,
} from "@graph-bench/langgraph";
import type { Records } from "../records";
import { type AttachedServers, openDiscovery } from "./attached-servers";
import { exampleFromSchema } from "./graph-input";

export type {
	AttachOutcome,
	DiscoveryRecords,
	ServerView,
} from "./attached-servers";
export { AUTH_ENV, DEFAULT_SERVER, SERVER_WATCH_EVERY_MS } from "./consts";

import { RECORDED_INPUTS_SCAN } from "./consts";

export { attachVerb, briefVerb } from "./discovery-verbs";
export type { Reachability } from "./reachability";
export { unreachableWords } from "./unreachable-words";

async function assistantFor(
	discovery: AttachedGraphs,
	graphId: string,
): Promise<{ connection: ServerConnection; assistantId: string } | undefined> {
	const server = discovery.connectionOf(graphId);
	if (!server) return undefined;
	const remembered = discovery.assistantOf(graphId);
	if (remembered) return { connection: server, assistantId: remembered };
	const served = await AgentServer.graphs(server);
	const graph = served.find((each) => each.graph_id === graphId);
	return graph
		? { connection: server, assistantId: graph.assistant_id }
		: undefined;
}

/** `/assistants/{id}/graph`, live, never stored (PD52); subgraphs drawn inside unless `xray` is false (calls#D36). */
async function structure(
	discovery: AttachedGraphs,
	graphId: string,
	{ xray = true }: { xray?: boolean } = {},
): Promise<GraphDrawing | undefined> {
	const found = await assistantFor(discovery, graphId);
	return found
		? AgentServer.graph(found.connection, found.assistantId, { xray })
		: undefined;
}

/** `/assistants/{id}/schemas`, live. */
async function schemas(
	discovery: AttachedGraphs,
	graphId: string,
): Promise<GraphSchemas | undefined> {
	const found = await assistantFor(discovery, graphId);
	return found
		? AgentServer.schemas(found.connection, found.assistantId)
		: undefined;
}

/**
 * What an instance's discovery lets its callers do (c1-F12): the watch's tick and the start's attach, a graph's row
 * and connection, a server's connection, a run's graph by its assistant; the rest stays inside.
 */
export type AttachedGraphs = Pick<
	AttachedServers,
	| "attach"
	| "check"
	| "isEmpty"
	| "serverUrls"
	| "view"
	| "graphRow"
	| "connectionOf"
	| "connectionTo"
	| "assistantOf"
	| "graphOfAssistant"
>;

function open(
	records: Parameters<typeof openDiscovery>[0],
	opts: Parameters<typeof openDiscovery>[1],
): AttachedGraphs {
	return openDiscovery(records, opts);
}

/** A graph's first input (D16): the newest a recorded run took, else one built from `/schemas`; none when a required field has no default. */
export type InputExample =
	| { found: true; value: unknown; schema?: unknown }
	| { found: false; schema: unknown };

async function inputExample(
	discovery: AttachedGraphs,
	records: Pick<Records, "runs">,
	graphId: string,
): Promise<InputExample> {
	const recorded = records.runs
		.list({ graphId, limit: RECORDED_INPUTS_SCAN })
		.find((run) => run.input !== undefined && run.input !== null);
	const read = await schemas(discovery, graphId).catch(() => undefined);
	if (recorded)
		return { found: true, value: recorded.input, schema: read?.input_schema };
	const built = exampleFromSchema(read?.input_schema);
	return built === undefined
		? { found: false, schema: read?.input_schema }
		: { found: true, value: built, schema: read?.input_schema };
}

export const Discovery = { open, structure, schemas, inputExample };
