// The servers and graphs the page's menu lists (`/api/state`): each server with its graphs, their run counts and the
// hook's state; the graphs no attached server gives; an app-captured graph in the app's state, never its server's (L-7).
import {
	type AgentServerState,
	APP_RUNS_URL,
	type GraphServingState,
	type GraphState,
	isAppServer,
} from "@graph-bench/contracts";
import { Capture, captureFieldsOf, type ServerHooks } from "../capture";
import { type AttachedGraphs, Discovery, startPort } from "../discovery";
import { checkoutNameOf, isSameFolder, mainFolderOf } from "../lib/repository";
import type { Records, RunCountOfGraph } from "../records";
import { isServedByApp } from "../runs";
import type { Checkouts } from "./checkouts";

/** What the menu's servers are read from: the records and attached servers, per checkout where several are served. */
export interface MenuServersOptions {
	records: Records;
	discovery?: Pick<AttachedGraphs, "assistantOf">;
	attached?: {
		records: Records;
		discovery: Pick<AttachedGraphs, "assistantOf">;
	}[];
	/** Each server's hook, the poll's reading when not given. */
	hooksOf?: (serverUrls: string[]) => ServerHooks;
}

/** The checkouts' attached servers, as the menu reads them. */
export const attachedOf = (checkouts: Checkouts) =>
	checkouts.contexts().map((each) => ({
		records: each.records,
		discovery: Discovery.open(each.records, each),
	}));

/** The port the start command names, while nothing is attached. */
export async function startPortField(
	checkouts: Checkouts,
): Promise<{ startPort?: number }> {
	const { servers } = checkouts.page.records;
	return servers.list().length === 0
		? { startPort: await startPort(servers) }
		: {};
}

/** The hook's state in one server, as `doctor` reads it (capture-hook#D29): off when the folder has no langgraph.json. */
function captureFieldsOfServer(
	records: Records,
	discovery: Pick<AttachedGraphs, "assistantOf">,
	graphIds: string[],
	loadMark: string | null | undefined,
) {
	return captureFieldsOf(
		Capture.stateOfGraphs(
			records,
			(graphId) => discovery.assistantOf(graphId),
			graphIds,
			loadMark,
		),
	);
}

function serversOf(
	records: Records,
	discovery: Pick<AttachedGraphs, "assistantOf">,
	hooksOf: (serverUrls: string[]) => ServerHooks,
): AgentServerState[] {
	const graphs = records.graphs.list();
	const counts = new Map(
		records.runs.countsByGraph().map((counted) => [counted.graphId, counted]),
	);
	const servers = new Map<string, AgentServerState>(
		records.servers
			.list()
			// app-project#1261: the app's graphs carry their own entry; a server row a watch once wrote for it is stale
			.filter((server) => server.url !== APP_RUNS_URL)
			.map((server) => [
				server.url,
				{
					url: server.url,
					language: server.language,
					up: server.state === "up",
					state: server.state,
					...(server.attachedAt ? { attachedAt: server.attachedAt } : {}),
					...(server.attachedBy ? { attachedBy: server.attachedBy } : {}),
					graphs: [],
				},
			]),
	);
	for (const graph of graphs) {
		const server: AgentServerState = servers.get(graph.url) ?? {
			url: graph.url,
			language: graph.language,
			up: graph.state === "up",
			state: graph.state === "gone" ? undefined : graph.state,
			graphs: [],
		};
		const appState = appCapturedStateOf(
			records,
			counts.get(graph.graphId),
			graph.state,
		);
		server.graphs.push({
			graph_id: graph.graphId,
			assistant_id: graph.graphId,
			name: graph.graphId,
			...optionalState(appState),
			since: graph.since,
			...runCountFields(counts.get(graph.graphId)),
		});
		servers.set(graph.url, server);
	}
	// SH3-13: the hook's load mark, as bare gbench and doctor read it: hooked with no capture file yet is on, not off;
	// P-1: read as a poll reads it, the process probe not on every request
	const hooked = hooksOf(
		[...servers.values()].filter(({ up }) => up).map(({ url }) => url),
	);
	// T51: as doctor, a capture state only for a server that answers: a stopped one's hook says nothing now
	return [...servers.values()].map((server) => ({
		...server,
		...(server.up
			? captureFieldsOfServer(
					records,
					discovery,
					server.graphs.map((graph) => graph.graph_id),
					hooked.get(server.url),
				)
			: {}),
	}));
}

/** Every checkout's servers, each said whose it is when there are several. */
export function serversOfAll(options: MenuServersOptions): AgentServerState[] {
	const {
		records,
		discovery,
		attached,
		hooksOf = Capture.hooksOfServersOnPoll,
	} = options;
	const of = attached ?? (discovery ? [{ records, discovery }] : []);
	const { captureFolder, folder: project } = records.project;
	const running = Capture.hookedAppFolders(
		captureFolder,
		mainFolderOf(project),
	);
	return of
		.flatMap((each) => {
			const { folder } = each.records.project;
			const isAppRunning =
				of.length === 1
					? running.length > 0
					: running.some((other) => isSameFolder(other, folder));
			const servers = serversOf(each.records, each.discovery, hooksOf).map(
				(server) =>
					isAppServer(server) ? { ...server, isAppRunning } : server,
			);
			// one that has made no run has no graph to give it its entry; beside a server that answers, the process is its own
			if (
				running.some((other) => isSameFolder(other, folder)) &&
				servers.every(
					(server) => !isAppServer(server) && server.state === "cant-reach",
				)
			)
				servers.push({
					url: APP_RUNS_URL,
					language: "js",
					up: true,
					isAppRunning: true,
					graphs: [],
				});
			if (of.length === 1) return servers;
			const checkout = { name: checkoutNameOf(folder), folder };
			return servers.map((server) => ({ ...server, checkout }));
		})
		.sort((one, other) => (one.url < other.url ? -1 : 1));
}

/** The graphs whose runs are recorded and that no attached server gives: a server gone, or another checkout's. */
export function notAttachedOf(
	records: Records,
	servers: readonly AgentServerState[],
): GraphState[] {
	const given = new Set(
		servers.flatMap(({ graphs }) => graphs.map((each) => each.graph_id)),
	);
	return records.runs
		.countsByGraph()
		.filter(({ graphId }) => !given.has(graphId))
		.map((counted) => ({
			graph_id: counted.graphId,
			assistant_id: counted.graphId,
			name: counted.graphId,
			...optionalState(appCapturedStateOf(records, counted, "not-attached")),
			...runCountFields(counted),
		}));
}

/**
 * L-7: a graph the app captured runs of, while no server serves it, takes the app's state, never its server's: up; any
 * other graph keeps its own.
 */
function appCapturedStateOf(
	_records: Records,
	counted: RunCountOfGraph | undefined,
	state: GraphServingState,
): GraphServingState | undefined {
	if (!isServedByApp(counted, state)) return state;
	return "up";
}

const optionalState = (
	state: GraphServingState | undefined,
): Pick<GraphState, "state"> => (state ? { state } : {});

/** A graph's run counts as the menu reads them: all its runs, those the app made (L-7), those nested in another graph's
 * run, by that graph, when the newest began, and whether the last finished one failed; each absent with none. */
const runCountFields = (
	counted: RunCountOfGraph | undefined,
): Pick<
	GraphState,
	"runCount" | "appRunCount" | "nestedRunCounts" | "lastRunAt" | "lastRunFailed"
> => ({
	runCount: counted?.count ?? 0,
	...(counted?.fromApp ? { appRunCount: counted.fromApp } : {}),
	...(counted && Object.keys(counted.nestedIn).length
		? { nestedRunCounts: counted.nestedIn }
		: {}),
	...(counted ? { lastRunAt: counted.lastRunAt } : {}),
	...(counted?.lastRunFailed ? { lastRunFailed: true as const } : {}),
});
