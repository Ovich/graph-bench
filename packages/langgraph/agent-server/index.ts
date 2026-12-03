// The one way the bench reads an Agent Server (grounding §3, #D10). Reads only; never writes to the server.
import {
	ASSISTANTS_PAGE_SIZE,
	ASSISTANTS_PAGES_MAX,
	CONNECT_TIMEOUT_MS,
	REQUEST_TIMEOUT_MS,
	RETRY_PAUSE_MS,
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

export interface Connected {
	ok: true;
	info: ServerInfo;
	/** One entry per `graph_id`; throws `AssistantsRefused` when the server refuses the search. */
	graphs(): Promise<Graph[]>;
}

export interface Unreachable {
	ok: false;
	tried: string[];
	why: "refused" | "timeout" | "not-agent-server" | "unhealthy";
}

/** The server answered `/assistants/search` with a refusal: `needs-credentials` on 401/403. */
export class AssistantsRefused extends Error {
	constructor(
		readonly why: "needs-credentials" | "failed",
		readonly status: number,
	) {
		super(`/assistants/search answered ${status}`);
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
	return new URL(withScheme);
}

/** A bare port, or a URL on a loopback host, tries every loopback host, the given one first (#1118). */
function candidateUrls(urlOrPort: string): string[] {
	const trimmed = urlOrPort.trim();
	if (/^\d+$/.test(trimmed))
		return loopbackHosts.map((host) => `http://${host}:${trimmed}`);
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

async function fetchBounded(url: string, init?: RequestInit): Promise<Fetched> {
	try {
		const response = await fetch(url, {
			...init,
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
		});
		return { kind: "answered", response };
	} catch (error) {
		const timedOut =
			error instanceof DOMException && error.name === "TimeoutError";
		return { kind: "failed", why: timedOut ? "timeout" : "refused" };
	}
}

async function serverInfoAt(
	base: string,
	liveness: ServerInfo["liveness"],
): Promise<CandidateOutcome> {
	const fetched = await fetchBounded(`${base}/info`);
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

async function tryCandidate(base: string): Promise<CandidateOutcome> {
	const fetched = await fetchBounded(`${base}/ok`);
	if (fetched.kind === "failed") return { kind: "down", why: fetched.why };
	const status = fetched.response.status;
	await fetched.response.body?.cancel();
	if (fetched.response.ok) return serverInfoAt(base, "/ok");
	if (status === 401 || status === 403) return serverInfoAt(base, "/info");
	if (status >= 500) return { kind: "down", why: "unhealthy" };
	return { kind: "down", why: "not-agent-server" };
}

/** A server that answered (unhealthy, not an Agent Server) is the reason over one that did not. */
const whyRank: Record<Unreachable["why"], number> = {
	refused: 0,
	timeout: 1,
	"not-agent-server": 2,
	unhealthy: 3,
};

async function graphsOf(base: string): Promise<Graph[]> {
	const byGraphId = new Map<string, Graph>();
	for (let page = 0; page < ASSISTANTS_PAGES_MAX; page++) {
		const fetched = await fetchBounded(`${base}/assistants/search`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				limit: ASSISTANTS_PAGE_SIZE,
				offset: page * ASSISTANTS_PAGE_SIZE,
			}),
		});
		if (fetched.kind === "failed") throw new AssistantsRefused("failed", 0);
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

async function connect(
	urlOrPort: string,
	opts: { timeoutMs?: number } = {},
): Promise<Connected | Unreachable> {
	const candidates = candidateUrls(urlOrPort);
	const deadline = performance.now() + (opts.timeoutMs ?? CONNECT_TIMEOUT_MS);
	let why: Unreachable["why"] = "refused";
	do {
		for (const base of candidates) {
			const outcome = await tryCandidate(base);
			if (outcome.kind === "connected") {
				const info = outcome.info;
				return { ok: true, info, graphs: () => graphsOf(info.url) };
			}
			if (whyRank[outcome.why] > whyRank[why]) why = outcome.why;
		}
		// A server that answered without being healthy is told at once; only silence is retried.
		if (why === "not-agent-server" || why === "unhealthy") break;
		await Bun.sleep(RETRY_PAUSE_MS);
	} while (performance.now() < deadline);
	return { ok: false, tried: candidates, why };
}

export const AgentServer = { connect };
