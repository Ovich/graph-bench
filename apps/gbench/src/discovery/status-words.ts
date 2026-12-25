// The CLI's words of the bench's status (T126): each attached server's state, capture and graphs not served now, and an
// app project's line. Bare `gbench` prints them; `/api/state`'s `status` is the same strings, the page's one source.
import type { ServerStatusWords } from "@graph-bench/contracts";
import {
	Capture,
	type CaptureState,
	capturesTheStore,
	type ServerHooks,
	serverCaptureText,
} from "../capture";
import type { VerbContext } from "../lib/verb-handler";
import { Project } from "../project";
import type { Records } from "../records";
import { openDiscovery, type ServerView } from "./attached-servers";
import {
	isServedNow,
	lastSeenAtOf,
	lastSeenLine,
	notServedLine,
} from "./brief-serving";
import { AUTH_ENV } from "./consts";
import { notAnsweringWords, unreachableWords } from "./unreachable-words";

type InstanceContext = VerbContext<Records>;

export function stateWords(server: ServerView): string {
	switch (server.reachability.kind) {
		case "up":
			return "up";
		case "reloading":
			return notAnsweringWords.reloading;
		case "cant-reach":
			return notAnsweringWords.cantReach(server.url);
		case "unhealthy":
			return unreachableWords.unhealthy;
		case "not-agent-server":
			return unreachableWords["not-agent-server"];
		case "needs-credentials":
			return `needs credentials: set ${AUTH_ENV}, then gbench --stop and gbench`;
	}
}

/**
 * Each attached server in the CLI's words (T126): its state, its capture while served with its hook's build (T116d), what
 * it does not serve now, or, down, what it served when last seen (IS-3). The brief prints them; the page's status is the same strings.
 */
export function serverStatusOf(
	context: InstanceContext,
	servers: ServerView[],
	hooked: ServerHooks,
): {
	words: Record<string, ServerStatusWords>;
	captures: Map<string, CaptureState>;
	isHooked: boolean;
} {
	const captures = new Map(
		servers
			.filter(isServedNow)
			.map((server) => [server.url, captureOf(context, server, hooked)]),
	);
	const words = Object.fromEntries(
		servers.map((server): [string, ServerStatusWords] => {
			const capture = captures.get(server.url);
			const hook = hooked.get(server.url);
			const notServed = notServedLine(server);
			const lastSeen = lastSeenLine(server);
			const lastSeenAt = lastSeenAtOf(server);
			return [
				server.url,
				{
					state: stateWords(server),
					...(capture
						? {
								capture: serverCaptureText(capture, hook),
							}
						: {}),
					...(notServed ? { notServed } : {}),
					...(lastSeen ? { lastSeen } : {}),
					...(lastSeenAt ? { lastSeenAt } : {}),
				},
			];
		}),
	);
	const isHooked = [...captures.values()].some(capturesTheStore);
	return { words, captures, isHooked };
}

/** The hook's state in a server, as `doctor` reads it (field-019#D5): from the capture folder, graphs the project declares. */
function captureOf(
	context: InstanceContext,
	server: ServerView,
	hooked: ServerHooks,
): CaptureState {
	const discovery = openDiscovery(context.records, context);
	return Capture.stateOfGraphs(
		context.records,
		(graphId) => discovery.assistantOf(graphId),
		server.graphs.map((graph) => graph.graphId),
		hooked.get(server.url),
		server.url,
	);
}

/**
 * An app project's line (app-project#1261, T126): no langgraph.json and not several servers' root; none for a served
 * project. The brief prints it; the page's status is the same string.
 */
export function appProjectLine(
	context: Pick<InstanceContext, "folder" | "records">,
): string | undefined {
	if (Project.find(context.folder) || Project.several(context.folder).length)
		return undefined;
	const latest = context.records.runs.list({ limit: 1 })[0];
	if (latest) return `app project: latest run ${latest.graphId}/${latest.name}`;
	return Capture.hookedAppRunsIn(context.records.project)
		? "app project: the app is running, no run yet; use it, and each run of its graphs is kept"
		: "app project: no run yet; capture its calls, or bring recorded requests in from a folder";
}
