// discovery (plan §3, D1, D12, D13): attach a server's graphs by URL, remember each graph's URL in the records,
// and say, tick by tick, whether each server can be reached. Knows nothing of runs.
import { AgentServer, type GraphDrawing } from "@graph-bench/langgraph";
import { type AttachedServers, openDiscovery } from "./attached-servers";
import {
	assistantFor,
	firstRunLine,
	inputExample,
	schemas,
} from "./graph-input";

export type {
	AttachOutcome,
	DiscoveryRecords,
	ServerView,
} from "./attached-servers";
export { alsoServesLine } from "./brief-serving";
export {
	ATTACH_EVERY_TICKS,
	AUTH_ENV,
	DEFAULT_SERVERS,
	discoveryOff,
	SERVER_WATCH_EVERY_MS,
} from "./consts";
export { attachVerb, briefVerb, detachVerb } from "./discovery-verbs";
export type { Reachability } from "./reachability";
export {
	recordServedServers,
	runningServers,
	serverFolderServing,
	sharedFolderLines,
	startPort,
} from "./running-servers";
export { appProjectLine, serverStatusOf } from "./status-words";
export { notAgentServerNext, unreachableWords } from "./unreachable-words";

/** `/assistants/{id}/graph`, live; subgraphs drawn inside unless `xray` is false (calls#D36). */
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

/** A served graph's steps by name, a subgraph and its own among them; none where no server answers for it. */
async function stepsServed(
	discovery: AttachedGraphs,
	graphId: string,
): Promise<string[] | undefined> {
	const drawing = await structure(discovery, graphId).catch(() => undefined);
	return (
		drawing && [
			...new Set(
				drawing.nodes
					.flatMap(({ id }) => id.split(":"))
					.filter((step) => !step.startsWith("__")),
			),
		]
	);
}

/**
 * What an instance's discovery lets its callers do (c1-F12): the watch's tick and the start's attach, a graph's row
 * and connection, a server's connection, a run's graph by its assistant; the rest stays inside.
 */
export type AttachedGraphs = Pick<
	AttachedServers,
	| "attach"
	| "attachFound"
	| "detach"
	| "check"
	| "answersNow"
	| "isEmpty"
	| "serverUrls"
	| "view"
	| "viewNow"
	| "graphRow"
	| "reachabilityOf"
	| "connectionOf"
	| "connectionTo"
	| "assistantOf"
	| "graphOfAssistant"
	| "recordStructures"
>;

function open(
	records: Parameters<typeof openDiscovery>[0],
	opts: Parameters<typeof openDiscovery>[1],
): AttachedGraphs {
	return openDiscovery(records, opts);
}

export type { InputExample, InputSkeleton } from "./graph-input";
export { inputSkeletonOf, placeholderPathOf } from "./graph-input";

export const Discovery = {
	/** The graph's first-run line without the network, for the read API (fixes#D7, v2-F4). */
	open,
	structure,
	stepsServed,
	schemas,
	inputExample,
	firstRunLine,
};
