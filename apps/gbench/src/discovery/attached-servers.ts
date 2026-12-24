// Discovery's own memory over the records (plan §3 discovery): the servers, their graphs and their reachability.

import {
	APP_RUNS_URL,
	type GraphMark,
	isAppServer,
	type MarkCause,
} from "@graph-bench/contracts";
import {
	AgentServer,
	AssistantsRefused,
	type Graph,
	SCHEMAS_READ_LIMIT_MS,
	type ServerConnection,
	type ServerInfo,
	type Unreachable,
} from "@graph-bench/langgraph";
import { COMMAND_SAFE_GRAPH_ID } from "../lib/command-lines";
import { type AttachSource, graphMarkNow, type Records } from "../records";
import { BRIEF_CHECK_MS, DEFAULT_SERVERS, discoveryOff } from "./consts";
import {
	nextReachability,
	type ProbeOutcome,
	type Reachability,
	reachabilityFromRecord,
} from "./reachability";
import {
	namedByLocalhost,
	ownServers,
	type RunningServer,
	recordServedServers,
	runningServers,
} from "./running-servers";
import { notAnsweringWords, unreachableWords } from "./unreachable-words";

/** What discovery reads and writes in the records (records/ is the only store; discovery keeps no file). */
export interface DiscoveryRecords {
	graphs: {
		list(): Array<{
			graphId: string;
			url: string;
			language: string;
			state: string;
		}>;
		upsert(row: {
			graphId: string;
			url: string;
			language: string;
			state: string;
		}): void;
		remove(graphId: string): void;
	};
	servers: {
		list(): Array<{
			url: string;
			language: string;
			state: string;
			attachedAt?: string;
			attachedBy?: AttachSource;
		}>;
		upsert(row: {
			url: string;
			language: string;
			state: string;
			attachedBy?: AttachSource;
		}): void;
		remove(url: string): void;
		moveTo(from: string, to: string): void;
	};
	state: {
		setSchemas(
			graphId: string,
			schemas: {
				inputSchema?: unknown;
				outputSchema?: unknown;
				stateSchema?: unknown;
				configSchema?: unknown;
				contextSchema?: unknown;
			},
		): void;
	};
	activity: {
		add(row: {
			kind: "verb" | "event";
			act: boolean;
			graphId?: string;
			run?: string;
			text: string;
			/** The mark the row sets on its graph (D28); null clears it. */
			mark?: GraphMark | null;
			/** Why its down mark: its server's silence (V3-13); absent, a failed run. */
			markCause?: MarkCause;
		}): number;
		/** The newest row that sets a graph's mark (null: cleared), its cause and words; none when no row ever did (SH3-4). */
		lastMarkOf(
			graphId: string,
		):
			| { mark: GraphMark | null; markCause?: MarkCause; text: string }
			| undefined;
	};
}

type GraphReachability = Reachability["kind"] | "gone";

interface AttachedGraph {
	graphId: string;
	url: string;
	language: ServerInfo["language"];
	state: GraphReachability;
}

/** A graph this attach left with the server it was already attached from, and who attached that server, when (field-019#D7). */
export interface AttachRefusal {
	graphId: string;
	attachedFrom: string;
	attachedAt?: string;
	attachedBy?: AttachSource;
}

/** The servers found while nothing is attached. */
export interface FoundServers {
	/** This checkout's: one is attached, several only named. */
	own: RunningServer[];
	/** Those whose process does not tell which folder it serves. */
	unknown: RunningServer[];
}

/** How Activity ends the line of a server attached by itself, because this checkout runs it. */
export const FOUND_HERE = " (running from this checkout)";

/** What `detach` took away, and what it could not find. */
type DetachOutcome =
	| { kind: "detached"; what: string; graphIds: string[] }
	| { kind: "unknown-target"; attached: string[] };

/** A server address's host and port, with or without its scheme; undefined for one that is not an address. */
function hostAndPort(
	address: string,
): { host: string; port: string } | undefined {
	const bare = address
		.trim()
		.replace(/^https?:\/\//, "")
		.replace(/\/+$/, "");
	try {
		const { hostname, port } = new URL(`http://${bare}`);
		return { host: hostname, port };
	} catch {
		return undefined;
	}
}

const LOOPBACK_LITERALS = ["127.0.0.1", "[::1]"];

/**
 * The one comparison of server addresses (CI-1): a typed or found address against a recorded URL, the same server when
 * written alike under any scheme, typed as its bare port, or on the same port with `localhost` on one side and a loopback
 * literal on the other, `localhost` naming whichever loopback answers. Two literals stay two servers (T91, field-019#D17).
 */
export function isSameAgentServer(recorded: string, typed: string): boolean {
	if (recorded.endsWith(`:${typed.trim()}`)) return true;
	const left = hostAndPort(recorded);
	const right = hostAndPort(typed);
	if (!left || !right || left.port !== right.port) return false;
	if (left.host === right.host) return true;
	return (
		(left.host === "localhost" && LOOPBACK_LITERALS.includes(right.host)) ||
		(right.host === "localhost" && LOOPBACK_LITERALS.includes(left.host))
	);
}

export type AttachOutcome =
	| {
			kind: "attached";
			server: ServerInfo;
			attached: AttachedGraph[];
			refused: AttachRefusal[];
			/** Served graph_ids no command line carries (SECURITY.md): never attached, said refused. */
			unsafe: string[];
	  }
	| { kind: "unreachable"; tried: string[]; why: Unreachable["why"] }
	| { kind: "needs-credentials"; server: ServerInfo }
	| { kind: "graphs-unreadable"; server: ServerInfo; status: number }
	| { kind: "unknown-graph"; graphId: string }
	| { kind: "unsafe-graph"; graphId: string };

/**
 * An attach is always a verb's act: `attach`, the bare `gbench`, or the instance's start attach, the instance being
 * started by a verb. Its rows are said by that verb's row, Activity reading them as its one line (experience-fixes#D16,
 * v2-F2); the 1 s watch's reconcile rows are the bench's own events, never flagged.
 */
const SAID_BY_VERB = { saidByVerb: true as const };

export interface ServerView {
	url: string;
	language: string;
	reachability: Reachability;
	graphs: AttachedGraph[];
	/** Graphs this server serves whose `graph_id` is attached from another URL (D1). */
	alsoServes: Array<{ graphId: string; attachedFrom: string }>;
}

type GraphsRead =
	| { kind: "read"; graphs: Graph[] }
	| { kind: "needs-credentials" }
	| { kind: "failed"; status: number };

async function readGraphs(connection: ServerConnection): Promise<GraphsRead> {
	try {
		return { kind: "read", graphs: await AgentServer.graphs(connection) };
	} catch (error) {
		// any other failure of the read is the server answering badly: the tick still yields a state (R11)
		if (!(error instanceof AssistantsRefused))
			return { kind: "failed", status: 0 };
		return error.why === "needs-credentials"
			? { kind: "needs-credentials" }
			: { kind: "failed", status: error.status };
	}
}

/** A server's graphs split: those the bench attaches, and the graph_ids no command line carries (SECURITY.md). */
function bySafeGraphId(graphs: Graph[]): { safe: Graph[]; unsafe: string[] } {
	const safe = graphs.filter((graph) =>
		COMMAND_SAFE_GRAPH_ID.test(graph.graph_id),
	);
	const unsafe = graphs
		.filter((graph) => !COMMAND_SAFE_GRAPH_ID.test(graph.graph_id))
		.map((graph) => graph.graph_id);
	return { safe, unsafe };
}

/** V9-2: a server that answers, unhealthy or not as an Agent Server, is never read as silence. */
function probeOutcomeOf(why: Unreachable["why"]): ProbeOutcome {
	return why === "unhealthy" || why === "not-agent-server" ? why : "silent";
}

/** The servers and graphs one instance attached, their state kept in the records and in memory. */
export class AttachedServers {
	private readonly reachabilityByUrl = new Map<string, Reachability>();
	/** The servers this bench has seen answer: its first answer from each settles what an earlier bench left (SH3-4). */
	private readonly answeredOnce = new Set<string>();
	/** The check under way of each server, and which question it is. */
	private readonly checks = new Map<
		string,
		{ question: number; check: Promise<Reachability> }
	>();
	/** The questions put to the servers so far, checks and briefs alike, in order: no clock tells two apart. */
	private questions = 0;
	/** The servers whose address was looked at once: whether `localhost` reaches them. */
	private readonly named = new Set<string>();
	private readonly assistantByGraph = new Map<string, string>();
	private readonly alsoServesByUrl = new Map<
		string,
		Array<{ graphId: string; attachedFrom: string }>
	>();

	constructor(
		private readonly records: DiscoveryRecords,
		private readonly headers: Record<string, string>,
		private readonly now: () => number,
		private readonly defaultServers: readonly string[] = DEFAULT_SERVERS,
		private readonly isUpElsewhere: (graphId: string) => boolean = () => false,
		/** The mark its recorded runs give a graph: waiting, running, or none. */
		private readonly runsMarkOf: (graphId: string) => GraphMark | null = () =>
			null,
		/** The project's folder in this checkout, and the dev servers running on the machine. */
		private readonly folder = "",
		private readonly running: () => Promise<RunningServer[]> = runningServers,
		/** The default addresses as `localhost` names them where it reaches one server: what listens now decides. */
		private readonly byLocalhost: (
			addresses: readonly string[],
		) => Promise<string[]> = namedByLocalhost,
	) {}

	/** The watch's state of a server; at the instance's start, the one the records kept (R1). */
	reachabilityOf(url: string): Reachability {
		const known = this.reachabilityByUrl.get(url);
		if (known) return known;
		const recorded = this.records.servers
			.list()
			.find((row) => row.url === url)?.state;
		const fromRecord = reachabilityFromRecord(recorded);
		this.reachabilityByUrl.set(url, fromRecord);
		return fromRecord;
	}

	/**
	 * The connection to the server a graph is attached from, its auth header included; undefined for an unknown graph and
	 * for an app's (app-project#1261): `app:/…` is asked of a machine named app, where the network has one.
	 */
	connectionOf(graphId: string): ServerConnection | undefined {
		const row = this.graphRow(graphId);
		return row && !isAppServer(row) ? this.connectionTo(row.url) : undefined;
	}

	connectionTo(url: string): ServerConnection {
		return { url, headers: this.headers };
	}

	private graphRows(): AttachedGraph[] {
		return this.records.graphs.list().map((row) => ({
			graphId: row.graphId,
			url: row.url,
			language: row.language as ServerInfo["language"],
			state: row.state as GraphReachability,
		}));
	}

	graphRow(graphId: string): AttachedGraph | undefined {
		return this.graphRows().find((row) => row.graphId === graphId);
	}

	/** The servers the records know: each graph's URL and every server recorded with none (D40 (2)). */
	serverUrls(): string[] {
		this.dropGoneOnlyServers();
		return this.recordedServerUrls();
	}

	private recordedServerUrls(): string[] {
		const urls = new Set(this.records.servers.list().map((row) => row.url));
		for (const row of this.graphRows())
			if (row.state !== "gone") urls.add(row.url);
		// app-project#1261: an app's graphs have no server to reach, so the watch never checks (and never marks) them
		urls.delete(APP_RUNS_URL);
		return [...urls];
	}

	/** A server is dropped with all its graph rows, the credentials server of D40 (2) having none. */
	private removeServer(url: string) {
		for (const row of this.graphRows())
			if (row.url === url) {
				this.records.graphs.remove(row.graphId);
				this.assistantByGraph.delete(row.graphId);
			}
		this.records.servers.remove(url);
		this.reachabilityByUrl.delete(url);
		this.alsoServesByUrl.delete(url);
	}

	/** field-019#D16, #D20 (1): a server whose graph rows are all gone is dropped, wherever servers are read or written. */
	private dropGoneOnlyServers() {
		const rows = this.graphRows();
		for (const url of new Set(rows.map((row) => row.url)))
			if (
				rows
					.filter((row) => row.url === url)
					.every((row) => row.state === "gone")
			)
				this.removeServer(url);
	}

	view(): ServerView[] {
		const languages = new Map(
			this.records.servers.list().map((row) => [row.url, row.language]),
		);
		return this.serverUrls().map((url) => {
			const graphs = this.graphRows().filter((row) => row.url === url);
			return {
				url,
				language: languages.get(url) ?? graphs[0]?.language ?? "js",
				reachability: this.reachabilityOf(url),
				graphs,
				alsoServes: this.alsoServesByUrl.get(url) ?? [],
			};
		});
	}

	/** Who attached a server and when, as its row says; nothing for a row from before 0.1.9. */
	private attachSourceOf(
		url: string,
	): Pick<AttachRefusal, "attachedAt" | "attachedBy"> {
		const row = this.records.servers.list().find((each) => each.url === url);
		return {
			...(row?.attachedAt ? { attachedAt: row.attachedAt } : {}),
			...(row?.attachedBy ? { attachedBy: row.attachedBy } : {}),
		};
	}

	/** A server that answered, under the URL it is already recorded at when that is the same server (CI-1). */
	private asRecorded(found: ServerInfo): ServerInfo {
		const recorded = this.recordedServerUrls().find((url) =>
			isSameAgentServer(url, found.url),
		);
		return recorded ? { ...found, url: recorded } : found;
	}

	/** The attached graph an assistant belongs to, as its server last listed it. */
	graphOfAssistant(assistantId: string): string | undefined {
		for (const [graphId, assistant] of this.assistantByGraph)
			if (assistant === assistantId) return graphId;
		return undefined;
	}

	assistantOf(graphId: string): string | undefined {
		return this.assistantByGraph.get(graphId);
	}

	/** Attach every graph a server serves; a `graph_id` attached from another URL is refused, per graph (D1). */
	async attach(
		address: string,
		attachedBy: AttachSource,
		how = attachedBy === "probe" ? " (found by the start probe)" : "",
	): Promise<AttachOutcome> {
		this.dropGoneOnlyServers();
		const found = await AgentServer.connect(address, {
			headers: this.headers,
			// one tried by itself is tried again by the watch
			...(attachedBy === "probe" ? { timeoutMs: 0 } : {}),
		});
		if (!found.ok)
			return { kind: "unreachable", tried: found.tried, why: found.why };
		const read = await readGraphs(found.connection);
		// named after the read: the watch may have renamed this server's row (by `localhost`) while it waited (CI-1)
		const server = this.asRecorded(found.info);
		this.reachabilityByUrl.set(server.url, {
			kind: "up",
			answeredAt: this.now(),
		});
		switch (read.kind) {
			case "needs-credentials":
				this.reachabilityByUrl.set(server.url, { kind: "needs-credentials" });
				this.records.servers.upsert({
					url: server.url,
					language: server.language,
					state: "needs-credentials",
					attachedBy,
				});
				return { kind: "needs-credentials", server };
			case "failed":
				return { kind: "graphs-unreadable", server, status: read.status };
			case "read":
				break;
		}
		const refused: AttachRefusal[] = [];
		const { safe, unsafe } = bySafeGraphId(read.graphs);
		const attachable = safe.filter((graph) => {
			const known = this.graphRow(graph.graph_id);
			this.assistantByGraph.set(graph.graph_id, graph.assistant_id);
			if (known && known.url !== server.url) {
				refused.push({
					graphId: graph.graph_id,
					attachedFrom: known.url,
					...this.attachSourceOf(known.url),
				});
				return false;
			}
			return true;
		});
		// D1 (v2-F3): an attach whose every graph is refused attaches nothing, so it records no server either
		if (attachable.length === 0 && refused.length + unsafe.length > 0) {
			this.reachabilityByUrl.delete(server.url);
			return { kind: "attached", server, attached: [], refused, unsafe };
		}
		this.records.servers.upsert({
			url: server.url,
			language: server.language,
			state: "up",
			attachedBy,
		});
		const attached: AttachedGraph[] = [];
		const newlyAttached = new Set<string>();
		// SH3-4: graphs the watch marked down (a restart's first look that did not reach their server) are up again here
		const cameBack = new Set<string>();
		for (const graph of attachable) {
			const known = this.graphRow(graph.graph_id);
			if (
				known?.state &&
				markOf(reachabilityFromRecord(known.state)) === "down"
			)
				cameBack.add(graph.graph_id);
			const row: AttachedGraph = {
				graphId: graph.graph_id,
				url: server.url,
				language: server.language,
				state: "up",
			};
			this.records.graphs.upsert(row);
			attached.push(row);
			if (!known) newlyAttached.add(graph.graph_id);
		}
		// Each attach is an act at its first graph by graph_id, the first attach and every later one
		// (see-graph#D28, #D40 (6), v2-F1): that graph's row is an act; the others only mark new.
		const byGraphId = [...attached].sort((left, right) =>
			left.graphId < right.graphId ? -1 : 1,
		);
		const firstGraphId = byGraphId[0]?.graphId;
		for (const each of byGraphId) {
			const isNew = newlyAttached.has(each.graphId);
			const isBack = cameBack.has(each.graphId);
			if (!isNew && !isBack && each.graphId !== firstGraphId) continue;
			this.records.activity.add({
				kind: "event",
				act: each.graphId === firstGraphId,
				graphId: each.graphId,
				text: `attached ${each.graphId} from ${server.url}${how}`,
				// a graph back up clears what its silence marked: its runs' mark, or none (as the watch's own "back" does)
				...(isNew
					? { mark: this.runsMarkOf(each.graphId) ?? "new" }
					: isBack
						? { mark: this.runsMarkOf(each.graphId) }
						: {}),
				...SAID_BY_VERB,
			});
		}
		this.alsoServesByUrl.set(server.url, refused);
		this.recordSchemas(
			found.connection,
			attachable.map((graph) => graph.graph_id),
		);
		// D40 (6) (v4-F1, v3-F11): listed by graph_id, the first listed is the one followed
		attached.sort((left, right) => (left.graphId < right.graphId ? -1 : 1));
		return { kind: "attached", server, attached, refused, unsafe };
	}

	/**
	 * Each graph's schemas as its server gives them, into the records (graph-bench-state#D1); one unread is left as it was.
	 * Read after attach answers, one graph at a time, each waited on (T34): a JS server infers an Annotation graph's
	 * schemas in a worker per read, so reads at once, or cut short and sent again, stack gigabytes on the person's server.
	 */
	private recordSchemas(connection: ServerConnection, graphIds: string[]) {
		const waited = { ...connection, readLimitMs: SCHEMAS_READ_LIMIT_MS };
		void (async () => {
			for (const graphId of graphIds) {
				const assistantId = this.assistantByGraph.get(graphId);
				if (!assistantId) continue;
				const read = await AgentServer.schemas(waited, assistantId).catch(
					() => undefined,
				);
				if (!read) continue;
				try {
					this.records.state.setSchemas(graphId, {
						inputSchema: read.input_schema,
						outputSchema: read.output_schema,
						stateSchema: read.state_schema,
						configSchema: read.config_schema,
						contextSchema: read.context_schema,
					});
				} catch {
					return; // the records closed while it read: the next attach reads them again
				}
			}
		})();
	}

	/** Re-point one graph to another server, its history kept (D1). */
	async repoint(graphId: string, address: string): Promise<AttachOutcome> {
		if (!COMMAND_SAFE_GRAPH_ID.test(graphId))
			return { kind: "unsafe-graph", graphId };
		const found = await AgentServer.connect(address, { headers: this.headers });
		if (!found.ok)
			return { kind: "unreachable", tried: found.tried, why: found.why };
		const read = await readGraphs(found.connection);
		const server = this.asRecorded(found.info);
		if (read.kind === "needs-credentials")
			return { kind: "needs-credentials", server };
		if (read.kind === "failed")
			return { kind: "graphs-unreadable", server, status: read.status };
		const graph = read.graphs.find((served) => served.graph_id === graphId);
		if (!graph) return { kind: "unknown-graph", graphId };
		const leftUrl = this.graphRow(graphId)?.url;
		// D7, #D20 (3): a graph whose current URL still answers and serves it stays there; a silent one moves
		if (
			leftUrl !== undefined &&
			leftUrl !== server.url &&
			(await this.stillServes(leftUrl, graphId))
		)
			return {
				kind: "attached",
				server,
				attached: [],
				refused: [
					{
						graphId,
						attachedFrom: leftUrl,
						...this.attachSourceOf(leftUrl),
					},
				],
				unsafe: [],
			};
		this.assistantByGraph.set(graphId, graph.assistant_id);
		this.reachabilityByUrl.set(server.url, {
			kind: "up",
			answeredAt: this.now(),
		});
		this.records.servers.upsert({
			url: server.url,
			language: server.language,
			state: "up",
			attachedBy: "attach",
		});
		const row: AttachedGraph = {
			graphId,
			url: server.url,
			language: server.language,
			state: "up",
		};
		this.records.graphs.upsert(row);
		this.recordSchemas(found.connection, [graphId]);
		if (leftUrl !== undefined && leftUrl !== server.url)
			this.dropIfEmpty(leftUrl);
		// D28, D1: a re-point is an attach, its graph an act (v2-F5)
		this.records.activity.add({
			kind: "event",
			act: true,
			graphId,
			text: `attached ${graphId} from ${server.url}`,
			...SAID_BY_VERB,
		});
		return {
			kind: "attached",
			server,
			attached: [row],
			refused: [],
			unsafe: [],
		};
	}

	/** Whether the server at `url` answers and lists the graph (the check before a graph leaves it). */
	private async stillServes(url: string, graphId: string): Promise<boolean> {
		const probed = await AgentServer.probe(this.connectionTo(url));
		if (!probed.ok) return false;
		const read = await readGraphs(probed.connection);
		return (
			read.kind === "read" &&
			read.graphs.some((served) => served.graph_id === graphId)
		);
	}

	/** D1, D27 (v4-F2), D16: a server no graph is attached from is no longer kept, nor its gone graphs; the credentials server of D40 (2) excepted. */
	private dropIfEmpty(url: string) {
		if (this.graphRows().some((row) => row.url === url && row.state !== "gone"))
			return;
		const state = this.records.servers
			.list()
			.find((row) => row.url === url)?.state;
		if (state === "needs-credentials") return;
		this.removeServer(url);
	}

	/**
	 * `gbench detach <url>|<graph>` (field-019#D16): the attachment goes, the history stays. A server takes its graphs
	 * with it; a graph leaves its server, which goes too when no served graph is left.
	 */
	detach(target: string): DetachOutcome {
		const graph = this.graphRow(target);
		if (graph) {
			this.records.graphs.remove(graph.graphId);
			this.assistantByGraph.delete(graph.graphId);
			this.dropIfEmpty(graph.url);
			return {
				kind: "detached",
				what: graph.graphId,
				graphIds: [graph.graphId],
			};
		}
		const url = this.recordedServerUrls().find((known) =>
			isSameAgentServer(known, target),
		);
		if (url === undefined)
			return { kind: "unknown-target", attached: this.recordedServerUrls() };
		const graphIds = this.graphRows()
			.filter((row) => row.url === url)
			.map((row) => row.graphId);
		this.removeServer(url);
		return { kind: "detached", what: url, graphIds };
	}

	/** Every attached server as it answers now, asked together; one without an answer in time is not up. */
	async viewNow(): Promise<ServerView[]> {
		const asked = ++this.questions;
		await Promise.race([
			Promise.allSettled(
				this.serverUrls().map((url) => this.check(url, asked)),
			),
			Bun.sleep(BRIEF_CHECK_MS),
		]);
		return this.view().map((server) => {
			const { reachability: last } = server;
			// up only by an answer to a question sent since: one under way before, or carried over a miss, is older
			return last.kind === "up" && !((last.question ?? 0) > asked)
				? {
						...server,
						reachability: { kind: "reloading", lastAnswerAt: last.answeredAt },
					}
				: server;
		});
	}

	/** Whether a graph's server answers a probe sent now: never the watch's last state, nor its patience with misses. */
	async answersNow(graphId: string): Promise<boolean> {
		const url = this.graphRow(graphId)?.url;
		return (
			url !== undefined && (await AgentServer.probe(this.connectionTo(url))).ok
		);
	}

	/**
	 * One check of a server (D12), shared by the watch's tick and a brief that ask at once; returns its reachability.
	 * `after`: a question one under way was sent before is not answered by it, so another is sent.
	 */
	check(url: string, after = 0): Promise<Reachability> {
		const underWay = this.checks.get(url);
		if (underWay && underWay.question > after) return underWay.check;
		const question = ++this.questions;
		const check = this.checked(url, question).finally(() => {
			if (this.checks.get(url)?.check === check) this.checks.delete(url);
		});
		this.checks.set(url, { question, check });
		return check;
	}

	private async checked(url: string, question: number): Promise<Reachability> {
		const probed = await AgentServer.probe(this.connectionTo(url));
		let outcome: ProbeOutcome = probed.ok
			? "answered"
			: probeOutcomeOf(probed.why);
		let read: GraphsRead | undefined;
		if (probed.ok) {
			const byName = await this.nameByLocalhost(url);
			if (byName) return this.checked(byName, question);
			read = await readGraphs(probed.connection);
			if (read.kind === "needs-credentials") outcome = "needs-credentials";
		}
		if (
			outcome === "silent" &&
			nextReachability(this.reachabilityOf(url), outcome, this.now()).kind !==
				"up"
		) {
			const movedTo = await this.followMovedServer(url);
			if (movedTo) return this.reachabilityOf(movedTo);
		}
		// V3-3: the state as it is now, after every wait: a check sent alongside may have changed it since this one
		// began, and a step from what it was then records no change the records have not seen
		const previous = this.reachabilityOf(url);
		const reached = nextReachability(previous, outcome, this.now());
		const next =
			outcome === "answered" && reached.kind === "up"
				? { ...reached, question }
				: reached;
		this.reachabilityByUrl.set(url, next);
		if (next.kind !== previous.kind) this.recordChange(url, previous, next);
		else if (next.kind === "up" && outcome === "answered")
			this.clearSilenceLeftBefore(url);
		if (next.kind === "up" && outcome === "answered")
			this.answeredOnce.add(url);
		if (read?.kind === "read" && probed.ok)
			this.reconcile(url, probed.info.language, read.graphs, previous);
		return next;
	}

	/** A server found by itself at a loopback address is recorded by `localhost`, once that answers for the same one. */
	private async nameByLocalhost(url: string): Promise<string | undefined> {
		const isFound = this.attachSourceOf(url).attachedBy === "probe";
		if (this.named.has(url) || !isFound || discoveryOff()) return undefined;
		this.named.add(url);
		const [byName = url] = await namedByLocalhost([url]).catch(() => [url]);
		if (
			this.recordedServerUrls().includes(byName) ||
			!(await AgentServer.probe(this.connectionTo(byName))).ok
		)
			return undefined;
		this.records.servers.moveTo(url, byName);
		this.reachabilityByUrl.set(byName, this.reachabilityOf(url));
		this.reachabilityByUrl.delete(url);
		this.alsoServesByUrl.delete(url);
		return byName;
	}

	/**
	 * A server recorded at a literal loopback host that answers at another one (field-019#D17): re-pointed when the
	 * graphs it serves include every one attached from it, never to a host that is not loopback. Returns where it went.
	 */
	private async followMovedServer(url: string): Promise<string | undefined> {
		const attachedIds = this.graphRows()
			.filter((row) => row.url === url && row.state !== "gone")
			.map((row) => row.graphId);
		// a server with no graph of its own has nothing to follow; a sibling already recorded is another server's row (#D20 (3))
		if (attachedIds.length === 0) return undefined;
		const recordedUrls = new Set(
			this.records.servers.list().map((row) => row.url),
		);
		for (const sibling of AgentServer.loopbackSiblings(url)) {
			if (
				recordedUrls.has(sibling) ||
				new URL(sibling).hostname === "localhost"
			)
				continue;
			const probed = await AgentServer.probe(this.connectionTo(sibling));
			if (!probed.ok) continue;
			const read = await readGraphs(probed.connection);
			if (read.kind !== "read") continue;
			const servedIds = new Set(read.graphs.map((graph) => graph.graph_id));
			if (!attachedIds.every((graphId) => servedIds.has(graphId))) continue;
			this.records.servers.moveTo(url, sibling);
			this.reachabilityByUrl.delete(url);
			this.alsoServesByUrl.delete(url);
			this.reachabilityByUrl.set(sibling, {
				kind: "up",
				answeredAt: this.now(),
			});
			for (const graph of read.graphs)
				this.assistantByGraph.set(graph.graph_id, graph.assistant_id);
			for (const row of this.graphRows())
				if (row.url === sibling && row.state !== "gone")
					this.records.graphs.upsert({ ...row, state: "up" });
			for (const graphId of attachedIds)
				this.records.activity.add({
					kind: "event",
					act: false,
					graphId,
					text: `${graphId}: moved to ${sibling}`,
					mark: this.runsMarkOf(graphId),
				});
			return sibling;
		}
		return undefined;
	}

	/**
	 * SH3-4: at this bench's first answer from a server it found recorded up, a down mark its graphs still carry from an
	 * earlier bench's look that missed it (a restart while the server ran) is cleared, as the "back" that bench never saw
	 * would have: to the graph's runs' mark, or none. A failed run's mark is the graph's own and stays.
	 */
	private clearSilenceLeftBefore(url: string) {
		if (this.answeredOnce.has(url)) return;
		const silences = silenceTextsOf(url);
		for (const graph of this.graphRows())
			if (graph.url === url && graph.state !== "gone") {
				const last = this.records.activity.lastMarkOf(graph.graphId);
				if (last?.mark !== "down") continue;
				// V3-13's cause says it; a row from a build before it, only by its words
				const silent =
					last.markCause === undefined
						? silences.has(last.text)
						: last.markCause === SERVER_SILENCE.markCause;
				if (!silent) continue;
				this.records.activity.add({
					kind: "event",
					act: false,
					graphId: graph.graphId,
					text: changeText(
						url,
						{ kind: "cant-reach" } as Reachability,
						{
							kind: "up",
						} as Reachability,
					),
					mark: this.runsMarkOf(graph.graphId),
				});
			}
	}

	private recordChange(
		url: string,
		previous: Reachability,
		next: Reachability,
	) {
		for (const row of this.graphRows().filter((graph) => graph.url === url))
			if (row.state !== "gone")
				this.records.graphs.upsert({ ...row, state: next.kind });
		const language =
			this.records.servers.list().find((row) => row.url === url)?.language ??
			"js";
		this.records.servers.upsert({ url, language, state: next.kind });
		const text = changeText(url, previous, next);
		const graphs = this.graphRows().filter(
			(graph) => graph.url === url && graph.state !== "gone",
		);
		// one row per graph, so each is marked (R2); a server with no graph (needs credentials) gets one row
		if (graphs.length === 0)
			this.records.activity.add({ kind: "event", act: false, text });
		for (const graph of graphs) {
			// answering again clears what the server's silence marked, never a thread that waits or a run under way
			const mark =
				next.kind === "up" ? this.runsMarkOf(graph.graphId) : markOf(next);
			this.records.activity.add({
				kind: "event",
				act: false,
				graphId: graph.graphId,
				text,
				// the mark is the project's graph's: not down while another checkout's server has it up
				...(mark === undefined ||
				(mark === "down" && this.isUpElsewhere(graph.graphId))
					? {}
					: { mark, ...(mark === "down" ? SERVER_SILENCE : {}) }),
			});
		}
	}

	/** A server's graphs re-read: a new one attached, a missing one kept as gone, one attached elsewhere named (D1, D12). */
	private reconcile(
		url: string,
		language: ServerInfo["language"],
		served: Graph[],
		previous: Reachability,
	) {
		// a server that was down announces each graph it serves again (c1-F9: the state passed, not a flag)
		const cameBack = previous.kind !== "up";
		const alsoServes: Array<{ graphId: string; attachedFrom: string }> = [];
		// read once: the watch reconciles every server each second (T19)
		const rows = new Map(this.graphRows().map((row) => [row.graphId, row]));
		// SECURITY.md: a graph_id no command line carries is never attached, by the watch either
		for (const graph of bySafeGraphId(served).safe) {
			this.assistantByGraph.set(graph.graph_id, graph.assistant_id);
			const known = rows.get(graph.graph_id);
			if (known && known.url !== url) {
				alsoServes.push({ graphId: graph.graph_id, attachedFrom: known.url });
				continue;
			}
			if (known && known.state === "up") continue;
			this.records.graphs.upsert({
				graphId: graph.graph_id,
				url,
				language,
				state: "up",
			});
			if (!known || known.state === "gone" || cameBack)
				this.records.activity.add({
					kind: "event",
					act: false,
					graphId: graph.graph_id,
					text: known
						? `${graph.graph_id} served again by ${url}`
						: `attached ${graph.graph_id} from ${url} (new)`,
					...(known ? {} : { mark: this.runsMarkOf(graph.graph_id) ?? "new" }),
				});
		}
		const servedIds = new Set(served.map((graph) => graph.graph_id));
		for (const row of rows.values())
			if (
				row.url === url &&
				row.state !== "gone" &&
				!servedIds.has(row.graphId)
			) {
				this.records.graphs.upsert({ ...row, state: "gone" });
				this.records.activity.add({
					kind: "event",
					act: false,
					graphId: row.graphId,
					text: `${row.graphId}: not served by ${url} any more`,
				});
			}
		this.alsoServesByUrl.set(url, alsoServes);
	}

	/**
	 * While nothing is attached: the server this checkout runs, whatever its port; of several, none. Without one, each
	 * default address that answers (graph-bench-connect#D25), where `withDefaults` and no other checkout runs it.
	 * Returns those it could only name.
	 */
	async attachFound(withDefaults: boolean): Promise<FoundServers> {
		// the process list without an answer: whose a server is is not known now
		const running = discoveryOff()
			? undefined
			: await this.running().catch(() => undefined);
		if (!running) return { own: [], unknown: [] };
		const own = ownServers(this.folder, running);
		const others = running.flatMap((each) => (each.folder ? each.urls : []));
		// named first, then held against the others: `[::1]:2024` named `localhost` reaches another folder's server on
		// 127.0.0.1:2024 as well (T91)
		const named = own.length
			? []
			: await this.byLocalhost(this.defaultServers).catch(() => [
					...this.defaultServers,
				]);
		const free = named.filter(
			(address) => !others.some((url) => isSameAgentServer(url, address)),
		);
		const addresses = own.length
			? own.flatMap(({ urls }) => urls.slice(0, 1))
			: free;
		if (own.length === 1 || (own.length === 0 && withDefaults))
			await Promise.allSettled(
				addresses.map((address) =>
					this.attach(address, "probe", own.length ? FOUND_HERE : undefined),
				),
			);
		return { own, unknown: running.filter((each) => !each.folder) };
	}

	/** At the instance's start, and by every bare `gbench` while nothing is attached: the default servers (D40 (4)). */
	isEmpty(): boolean {
		return this.recordedServerUrls().length === 0;
	}
}

/** A reachability change's down mark is its server's silence, never a failed run (V3-13). */
const SERVER_SILENCE: { markCause: MarkCause } = { markCause: "server-silent" };

/** The words a down mark of a server's silence was recorded with, this build's and older builds' (rows before V3-13 carry no cause). */
function silenceTextsOf(url: string): Set<string> {
	const thisBuilds = (
		[
			"cant-reach",
			"unhealthy",
			"not-agent-server",
			"needs-credentials",
		] as const
	).map((kind) =>
		changeText(url, { kind: "up" } as Reachability, { kind } as Reachability),
	);
	const olderBuilds = [
		`can't reach ${url}`,
		`${url} not back · if it does not come back on its own, ask your agent to start it again`,
	];
	return new Set([...thisBuilds, ...olderBuilds]);
}

/** The mark a server that stops answering sets on its graphs (D12, D28): down, none while reloading. */
function markOf(next: Reachability): GraphMark | undefined {
	switch (next.kind) {
		case "up":
		case "reloading":
			return undefined;
		case "cant-reach":
		case "unhealthy":
		case "not-agent-server":
		case "needs-credentials":
			return "down";
	}
}

export function changeText(
	url: string,
	previous: Reachability,
	next: Reachability,
): string {
	switch (next.kind) {
		case "up":
			return previous.kind === "needs-credentials"
				? `${url} answers with credentials`
				: `${url} back`;
		// as bare gbench says it then (round 2), never words of its own
		case "reloading":
			return `${url} ${notAnsweringWords.reloading}`;
		case "cant-reach":
			return `${notAnsweringWords.cantReach(url)} · if it does not come back on its own, ask your agent to start it again`;
		case "unhealthy":
			return `${url} unhealthy: restart it in its project; the bench sees it come back`;
		case "not-agent-server":
			return `${url} ${unreachableWords["not-agent-server"]}`;
		case "needs-credentials":
			return `${url} needs credentials`;
	}
}

/** The servers a `gbench record` of this folder runs, beside those the command lines tell, each port once (T84). */
async function withRecordServed(
	running: RunningServer[],
	folder: string | undefined,
): Promise<RunningServer[]> {
	const recorded = folder ? await recordServedServers(folder) : [];
	const portOf = ({ urls }: RunningServer) => urls[0]?.replace(/.*:/, "");
	const ports = new Set(recorded.map(portOf));
	return [...running.filter((each) => !ports.has(portOf(each))), ...recorded];
}

const discoveryByRecords = new WeakMap<DiscoveryRecords, AttachedServers>();

/** The one discovery of an instance's records; the auth header (D13) is sent as `Authorization` on every call. */
export function openDiscovery(
	records: Records,
	opts: {
		authHeader: string | undefined;
		clock: () => Date;
		defaultServers?: readonly string[];
		runningServers?: () => Promise<RunningServer[]>;
		folder?: string;
		checkouts?: { isUpElsewhere(folder: string, graphId: string): boolean };
	},
): AttachedServers {
	const known = discoveryByRecords.get(records);
	if (known) return known;
	const headers: Record<string, string> = opts.authHeader
		? { authorization: opts.authHeader }
		: {};
	const opened = new AttachedServers(
		records,
		headers,
		() => opts.clock().getTime(),
		opts.defaultServers,
		(graphId) =>
			opts.checkouts?.isUpElsewhere(opts.folder ?? "", graphId) ?? false,
		(graphId) => graphMarkNow(records, { graphId, name: "" }),
		opts.folder,
		async () => {
			// a version's server runs from a checkout too, and is never the project's
			const ports = records.versions.list().map(({ port }) => `:${port}`);
			const running = opts.runningServers
				? await opts.runningServers()
				: await withRecordServed(await runningServers(), opts.folder);
			return running.filter(
				({ urls }) => !ports.some((port) => urls[0]?.endsWith(port)),
			);
		},
	);
	discoveryByRecords.set(records, opened);
	return opened;
}
