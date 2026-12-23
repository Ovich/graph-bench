// The one way the bench reads an Agent Server (grounding §3, #D10). Reads only; never writes to the server.
import {
	ASSISTANTS_PAGE_SIZE,
	ASSISTANTS_PAGES_MAX,
	CONNECT_TIMEOUT_MS,
	DRAWING_READ_LIMIT_MS,
	REQUEST_BOUND_TICK_MS,
	REQUEST_TIMEOUT_MS,
	REQUEST_WALL_LIMIT_FACTOR,
	RETRY_PAUSE_MS,
	SCHEMAS_READ_LIMIT_MS,
} from "./consts";

export interface ServerInfo {
	url: string;
	language: "js" | "python";
	version: string;
	/** The route that answered the liveness check: `/ok`, else `/info` (a JS server with auth refuses `/ok`, #1125). */
	liveness: "/ok" | "/info";
}

/** A graph as the Agent Server names it: its `graph_id` is the `langgraph.json` key. */
export interface Graph {
	graph_id: string;
	assistant_id: string;
	name: string;
}

/** An Agent Server's base URL and the headers every call to it carries (an `Authorization`, say). */
export interface ServerConnection {
	url: string;
	headers: Record<string, string>;
	/** How long the caller waits on one read (default `REQUEST_TIMEOUT_MS`). */
	readLimitMs?: number;
}

export interface Connected {
	ok: true;
	info: ServerInfo;
	/** The base URL that answered, with the headers given to `connect`. */
	connection: ServerConnection;
	/** One entry per `graph_id`; throws `AssistantsRefused` when the server refuses the search. */
	graphs(): Promise<Graph[]>;
}

export interface Unreachable {
	ok: false;
	tried: string[];
	/** `scheme-mismatch`: nothing answered on the scheme given, the other scheme (http/https) did. */
	why:
		| "refused"
		| "timeout"
		| "not-agent-server"
		| "unhealthy"
		| "scheme-mismatch";
}

/** The server answered `/assistants/search` with a refusal: `needs-credentials` on 401/403. */
export class AssistantsRefused extends Error {
	constructor(
		readonly why: "needs-credentials" | "failed",
		readonly status: number,
		/** No answer at all: in time, or a connection at all. */
		unanswered?: "timeout" | "refused",
	) {
		super(
			unanswered === "timeout"
				? "/assistants/search: no answer in time"
				: unanswered === "refused"
					? "/assistants/search: the connection was refused"
					: `/assistants/search answered ${status}`,
		);
	}
}

type CandidateOutcome =
	| { kind: "connected"; info: ServerInfo }
	| { kind: "down"; why: Unreachable["why"] };

const loopbackHosts = ["localhost", "127.0.0.1", "[::1]"];

/** The value is none of a port, `host:port` or an http(s) URL. */
export class MalformedServerAddress extends Error {
	constructor(readonly typed: string) {
		super(
			`not a server address: ${typed} (a port, host:port, or an http(s) URL)`,
		);
	}
}

/** An http(s) URL as given; `host:port` (`localhost:2024`, `[::1]:2024`) read as `http://host:port`. */
function serverUrlOf(typed: string): URL {
	const withScheme = /^https?:\/\//i.test(typed)
		? typed
		: /^(\[[0-9a-f:]+\]|[\w.-]+):\d+\/?$/i.test(typed)
			? `http://${typed}`
			: undefined;
	if (withScheme === undefined || !URL.canParse(withScheme))
		throw new MalformedServerAddress(typed);
	const url = new URL(withScheme);
	if (url.port === "0") throw new MalformedServerAddress(typed);
	return url;
}

function isPort(typed: string): boolean {
	const port = Number(typed);
	return Number.isInteger(port) && port >= 1 && port <= 65_535;
}

/** A bare port, or a URL on a loopback host, tries every loopback host, the given one first (#1118). */
function candidateUrls(urlOrPort: string): string[] {
	const trimmed = urlOrPort.trim();
	if (/^\d+$/.test(trimmed)) {
		if (!isPort(trimmed)) throw new MalformedServerAddress(trimmed);
		return loopbackHosts.map((host) => `http://${host}:${trimmed}`);
	}
	const url = serverUrlOf(trimmed);
	const base = `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, "")}`;
	if (!loopbackHosts.includes(url.hostname)) return [base];
	const others = loopbackHosts
		.filter((host) => host !== url.hostname)
		.map((host) => {
			const sibling = new URL(base);
			sibling.hostname = host;
			return sibling.toString().replace(/\/+$/, "");
		});
	return [base, ...others];
}

type Fetched =
	| { kind: "answered"; response: Response }
	| { kind: "failed"; why: "refused" | "timeout" };

/**
 * A request's bound counted in the server's time, not the bench's (V4-3b): of each look at the clock, only the tick it
 * was due after counts, so a bench too busy to take an answer in time never reads it as the server's silence. Bounded
 * by the clock too, at `REQUEST_WALL_LIMIT_FACTOR` times the limit. Aborts as `AbortSignal.timeout` does.
 */
function serverTimeLimit(limitMs: number): AbortSignal {
	const bound = new AbortController();
	const startedAt = performance.now();
	let lookedAt = startedAt;
	let serverTimeMs = 0;
	const look = setInterval(() => {
		const now = performance.now();
		serverTimeMs += Math.min(now - lookedAt, REQUEST_BOUND_TICK_MS);
		lookedAt = now;
		const overClock = now - startedAt >= limitMs * REQUEST_WALL_LIMIT_FACTOR;
		if (serverTimeMs < limitMs && !overClock) return;
		clearInterval(look);
		bound.abort(new DOMException("no answer in time", "TimeoutError"));
	}, REQUEST_BOUND_TICK_MS);
	// a bound never keeps a verb's process alive, as `AbortSignal.timeout` does not
	look.unref();
	return bound.signal;
}

async function fetchBounded(
	url: string,
	headers: Record<string, string>,
	init: RequestInit = {},
	limitMs = REQUEST_TIMEOUT_MS,
): Promise<Fetched> {
	try {
		const response = await fetch(url, {
			...init,
			headers: { ...headers, ...(init.headers as Record<string, string>) },
			signal: serverTimeLimit(limitMs),
		});
		return { kind: "answered", response };
	} catch (error) {
		const timedOut =
			error instanceof DOMException && error.name === "TimeoutError";
		return { kind: "failed", why: timedOut ? "timeout" : "refused" };
	}
}

async function serverInfoAt(
	connection: ServerConnection,
	liveness: ServerInfo["liveness"],
): Promise<CandidateOutcome> {
	const base = connection.url;
	const fetched = await fetchBounded(`${base}/info`, connection.headers);
	if (fetched.kind === "failed") return { kind: "down", why: fetched.why };
	if (!fetched.response.ok) return { kind: "down", why: "not-agent-server" };
	const body = (await fetched.response.json().catch(() => null)) as Record<
		string,
		unknown
	> | null;
	const jsVersion = body?.langgraph_js_version;
	const pyVersion = body?.langgraph_py_version;
	if (typeof jsVersion === "string")
		return {
			kind: "connected",
			info: { url: base, language: "js", version: jsVersion, liveness },
		};
	if (typeof pyVersion === "string")
		return {
			kind: "connected",
			info: { url: base, language: "python", version: pyVersion, liveness },
		};
	return { kind: "down", why: "not-agent-server" };
}

async function tryCandidate(
	connection: ServerConnection,
): Promise<CandidateOutcome> {
	const fetched = await fetchBounded(
		`${connection.url}/ok`,
		connection.headers,
	);
	if (fetched.kind === "failed") return { kind: "down", why: fetched.why };
	const status = fetched.response.status;
	await fetched.response.body?.cancel();
	if (fetched.response.ok) return serverInfoAt(connection, "/ok");
	if (status === 401 || status === 403)
		return serverInfoAt(connection, "/info");
	if (status >= 500) return { kind: "down", why: "unhealthy" };
	return { kind: "down", why: "not-agent-server" };
}

/** The same base on the other scheme, http for https and back. */
function otherScheme(base: string): string {
	return base.startsWith("https:")
		? `http:${base.slice("https:".length)}`
		: `https:${base.slice("http:".length)}`;
}

/** Nothing (or no Agent Server) answered on the scheme given: does the other scheme answer? (v3-F7) */
async function answersOnOtherScheme(
	connection: ServerConnection,
): Promise<boolean> {
	const outcome = await tryCandidate({
		...connection,
		url: otherScheme(connection.url),
	});
	return outcome.kind === "connected";
}

/** A server that answered (unhealthy, not an Agent Server) is the reason over one that did not. */
const whyRank: Record<Unreachable["why"], number> = {
	refused: 0,
	timeout: 1,
	"not-agent-server": 2,
	unhealthy: 3,
	"scheme-mismatch": 4,
};

function connectedTo(
	info: ServerInfo,
	headers: Record<string, string>,
): Connected {
	const connection = { url: info.url, headers };
	return { ok: true, info, connection, graphs: () => graphs(connection) };
}

/** Every graph the server serves, one per `graph_id`, read from `/assistants/search` page by page, each page waited on
 * the connection's `readLimitMs` (default `REQUEST_TIMEOUT_MS`). */
async function graphs(connection: ServerConnection): Promise<Graph[]> {
	const byGraphId = new Map<string, Graph>();
	for (let page = 0; page < ASSISTANTS_PAGES_MAX; page++) {
		const fetched = await fetchBounded(
			`${connection.url}/assistants/search`,
			connection.headers,
			{
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({
					limit: ASSISTANTS_PAGE_SIZE,
					offset: page * ASSISTANTS_PAGE_SIZE,
				}),
			},
			connection.readLimitMs,
		);
		if (fetched.kind === "failed")
			throw new AssistantsRefused("failed", 0, fetched.why);
		const { response } = fetched;
		if (response.status === 401 || response.status === 403)
			throw new AssistantsRefused("needs-credentials", response.status);
		if (!response.ok) throw new AssistantsRefused("failed", response.status);
		const assistants = (await response.json()) as Array<{
			graph_id: string;
			assistant_id: string;
			name?: string;
		}>;
		for (const assistant of assistants) {
			if (byGraphId.has(assistant.graph_id)) continue;
			byGraphId.set(assistant.graph_id, {
				graph_id: assistant.graph_id,
				assistant_id: assistant.assistant_id,
				name: assistant.name ?? assistant.graph_id,
			});
		}
		if (assistants.length < ASSISTANTS_PAGE_SIZE) break;
	}
	return [...byGraphId.values()];
}

/** A server that answered without being healthy: told at once, and named as the one host tried (v1-F9). */
function answered(why: Unreachable["why"]): boolean {
	return why === "unhealthy" || why === "not-agent-server";
}

type RoundOutcome =
	| { kind: "connected"; connected: Connected }
	| { kind: "down"; why: Unreachable["why"]; answeredAt?: string };

/** One round over the candidates: the first that connects, else the most telling reason (`whyRank`). */
async function bestOutcome(
	candidates: string[],
	headers: Record<string, string>,
): Promise<RoundOutcome> {
	let best: RoundOutcome & { kind: "down" } = { kind: "down", why: "refused" };
	for (const url of candidates) {
		const outcome = await tryCandidate({ url, headers });
		if (outcome.kind === "connected")
			return {
				kind: "connected",
				connected: connectedTo(outcome.info, headers),
			};
		if (whyRank[outcome.why] > whyRank[best.why])
			best = {
				kind: "down",
				why: outcome.why,
				...(answered(outcome.why) ? { answeredAt: url } : {}),
			};
	}
	return best;
}

async function connect(
	urlOrPort: string,
	opts: { timeoutMs?: number; headers?: Record<string, string> } = {},
): Promise<Connected | Unreachable> {
	const headers = opts.headers ?? {};
	const candidates = candidateUrls(urlOrPort);
	const deadline = performance.now() + (opts.timeoutMs ?? CONNECT_TIMEOUT_MS);
	let round: RoundOutcome & { kind: "down" } = { kind: "down", why: "refused" };
	do {
		const outcome = await bestOutcome(candidates, headers);
		if (outcome.kind === "connected") return outcome.connected;
		round = outcome;
		// only silence is retried
		if (answered(round.why)) break;
		await Bun.sleep(RETRY_PAUSE_MS);
	} while (performance.now() < deadline);
	let why = round.why;
	const first = candidates[0];
	if (
		why !== "unhealthy" &&
		first !== undefined &&
		(await answersOnOtherScheme({ url: first, headers }))
	)
		why = "scheme-mismatch";
	return {
		ok: false,
		tried: round.answeredAt ? [round.answeredAt] : candidates,
		why,
	};
}

/** One liveness check of a known connection, no retry and no other host: a watch's tick. */
async function probe(
	connection: ServerConnection,
): Promise<Connected | Unreachable> {
	const outcome = await tryCandidate(connection);
	if (outcome.kind === "connected")
		return connectedTo(outcome.info, connection.headers);
	return { ok: false, tried: [connection.url], why: outcome.why };
}

/** The server answered a read with a status other than 2xx; `needs-credentials` on 401/403. */
export class ServerRefused extends Error {
	constructor(
		readonly path: string,
		readonly status: number,
		/** No answer: what the connection itself said, when it said something. */
		readonly failure?: unknown,
	) {
		super(
			status || failure === undefined
				? `${path} answered ${status || "nothing"}`
				: `${path}: ${connectionFailureText(failure)}`,
		);
	}
	get needsCredentials(): boolean {
		return this.status === 401 || this.status === 403;
	}
	/** The server took the request and answered nothing within its bound: alive, not answering. */
	get isUnansweredInTime(): boolean {
		return (
			!this.status &&
			(this.failure as { name?: string } | undefined)?.name === "TimeoutError"
		);
	}
	/** No server at the address: the connection was refused, nothing listens on the port. */
	get nothingListens(): boolean {
		return (
			(this.failure as { code?: string } | undefined)?.code === "ECONNREFUSED"
		);
	}
}

/** What a request that got no answer met, in words: `the connection was closed before an answer (ECONNRESET)`. */
export function connectionFailureText(failure: unknown): string {
	const { code, name, message } = (failure ?? {}) as {
		code?: string;
		name?: string;
		message?: string;
	};
	const said = code ?? (name && name !== "Error" ? name : undefined);
	if (code === "ECONNRESET" || /socket hang up/i.test(message ?? ""))
		return `the connection was closed before an answer (${said ?? message})`;
	if (code === "ECONNREFUSED")
		return "the connection was refused (ECONNREFUSED): nothing listens there";
	if (name === "TimeoutError" || code === "ETIMEDOUT")
		return `no answer in time (${said})`;
	return `no answer: ${[said, message].filter(Boolean).join(": ") || String(failure)}`;
}

async function readJson(
	connection: ServerConnection,
	path: string,
): Promise<unknown> {
	const fetched = await fetchBounded(
		`${connection.url}${path}`,
		connection.headers,
		{},
		connection.readLimitMs,
	);
	if (fetched.kind === "failed") throw new ServerRefused(path, 0);
	if (!fetched.response.ok)
		throw new ServerRefused(path, fetched.response.status);
	return fetched.response.json();
}

/** A graph's drawing as the server gives it: nodes and edges; `xray` draws subgraphs' insides. */
export interface GraphDrawing {
	nodes: Array<{ id: string; type?: string; data?: unknown }>;
	edges: Array<{
		source: string;
		target: string;
		conditional?: boolean;
		data?: unknown;
	}>;
}

const GRAPH_ENDS = new Set(["__start__", "__end__"]);

/**
 * run-node#1247: a drawing's top-level nodes, and the nodes a thread can be written "as" so that nothing runs after
 * them: sinks first (every edge to `__end__`, or none), then nodes with a conditional edge that can reach `__end__`;
 * each group in ASCII order. Read it at `xray=0`.
 */
export function seedCandidatesOf(drawing: GraphDrawing): {
	nodes: string[];
	candidates: string[];
} {
	const nodes = drawing.nodes
		.map((node) => node.id)
		.filter((id) => !GRAPH_ENDS.has(id))
		.sort();
	const edgesFrom = (id: string) =>
		drawing.edges.filter((edge) => edge.source === id);
	const sinks = nodes.filter((id) =>
		edgesFrom(id).every((edge) => edge.target === "__end__"),
	);
	const ending = nodes.filter(
		(id) =>
			!sinks.includes(id) &&
			edgesFrom(id).some(
				(edge) => edge.conditional && edge.target === "__end__",
			),
	);
	return { nodes, candidates: [...sinks, ...ending] };
}

/** `/assistants/{id}/graph`, read live, never kept; bounded by `DRAWING_READ_LIMIT_MS` unless the caller names one. */
async function graph(
	connection: ServerConnection,
	assistantId: string,
	opts: { xray?: boolean } = {},
): Promise<GraphDrawing> {
	const query = opts.xray ? "?xray=1" : "";
	return (await readJson(
		{
			...connection,
			readLimitMs: connection.readLimitMs ?? DRAWING_READ_LIMIT_MS,
		},
		`/assistants/${encodeURIComponent(assistantId)}/graph${query}`,
	)) as GraphDrawing;
}

/** `/assistants/{id}/schemas`: the graph's input, output, state and config schemas as JSON Schema. */
export interface GraphSchemas {
	graph_id: string;
	input_schema?: unknown;
	output_schema?: unknown;
	state_schema?: unknown;
	config_schema?: unknown;
	context_schema?: unknown;
}

async function schemas(
	connection: ServerConnection,
	assistantId: string,
): Promise<GraphSchemas> {
	return (await readShared(
		connection,
		`/assistants/${encodeURIComponent(assistantId)}/schemas`,
	)) as GraphSchemas;
}

/**
 * `/assistants/{id}/subgraphs`: every subgraph's schemas at any depth, by its namespace (`refine`, `chapter|section`).
 */
async function subgraphSchemas(
	connection: ServerConnection,
	assistantId: string,
): Promise<Record<string, GraphSchemas>> {
	return (await readShared(
		connection,
		`/assistants/${encodeURIComponent(assistantId)}/subgraphs?recurse=true`,
	)) as Record<string, GraphSchemas>;
}

/** The schemas reads in flight, by server and path: every reader waits on the one request (T34). */
const sharedReads = new Map<string, Promise<unknown>>();

/**
 * A schemas read shared by every caller while it runs: a JS server infers an Annotation graph's schemas in a new worker
 * thread on each read until one ends (a full TypeScript program each), so a second request would stack another. The one
 * request is bounded by `SCHEMAS_READ_LIMIT_MS`; each caller waits its own `readLimitMs`, the request going on without it.
 */
function readShared(connection: ServerConnection, path: string) {
	const key = `${connection.url}${path}`;
	let reading = sharedReads.get(key);
	if (!reading) {
		reading = readJson(
			{ ...connection, readLimitMs: SCHEMAS_READ_LIMIT_MS },
			path,
		).finally(() => sharedReads.delete(key));
		sharedReads.set(key, reading);
	}
	let timer: ReturnType<typeof setTimeout> | undefined;
	const givenUp = new Promise<never>((_, reject) => {
		timer = setTimeout(
			() => reject(new ServerRefused(path, 0)),
			connection.readLimitMs ?? REQUEST_TIMEOUT_MS,
		);
	});
	return Promise.race([reading, givenUp]).finally(() => clearTimeout(timer));
}

/**
 * The other loopback hosts on a literal `127.0.0.1` or `[::1]` URL's port (field-019#D17): where a server that moved
 * between them would answer. `localhost` resolves to either, so it has none; a host that is not loopback has none.
 */
function loopbackSiblings(urlText: string): string[] {
	const url = new URL(urlText);
	if (url.hostname !== "127.0.0.1" && url.hostname !== "[::1]") return [];
	// the literal hosts first: `localhost` answers for either, so it only says where the server is not
	return [...loopbackHosts.slice(1), loopbackHosts[0] as string]
		.filter((host) => host !== url.hostname)
		.map((host) => {
			const sibling = new URL(urlText);
			sibling.hostname = host;
			return sibling.toString().replace(/\/+$/, "");
		});
}

export const AgentServer = {
	connect,
	probe,
	graphs,
	graph,
	schemas,
	subgraphSchemas,
	loopbackSiblings,
};
