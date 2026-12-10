// The instance's server (grounding#D9, #D12, #D20): the embedded page behind a one-time link and its session,
// the read API and its live feed (see-graph#D25), and the CLI's own routes behind the instance's secret. 127.0.0.1 only.
import {
	type InstancePing,
	VERB_NAMES,
	type VerbName,
	type VerbRequest,
} from "@graph-bench/contracts";
import pageHtml from "@graph-bench/page/src/index.html";
import linkUsedHtml from "@graph-bench/page/src/shell/link-used.html";
import { Discovery } from "../discovery";
import { Lab } from "../lab";
import { Recording } from "../recording";
import { GBENCH_VERSION } from "../version";
import { LINK_LIFETIME_MS, SESSION_COOKIE } from "./consts";
import { answerVerb } from "./control-api";
import type { InstanceLifetime } from "./lifetime";
import {
	activityResponse,
	cacheResponse,
	callDetailResponse,
	callsResponse,
	channelLogResponse,
	clientResponse,
	copyResponse,
	costResponse,
	experimentResponse,
	experimentsResponse,
	labResponse,
	labsResponse,
	liveResponse,
	pauseResponse,
	recordingsResponse,
	runDetailResponse,
	runsResponse,
	stateOf,
	stateSnapshotResponse,
	stateViewResponse,
	variantContextResponse,
} from "./read-api";
import type { InstanceContext } from "./verb-routes";

export interface PageServerOptions {
	folder: string;
	port: number;
	secret: string;
	/** What each verb's handler is given. */
	verbContext: InstanceContext;
	/** The start attach a verb waits on before it runs, bounded (experience-fixes#D16, w3-R18); absent, none. */
	startAttached?: Promise<void>;
	/** Told of every page's feed and every verb, so the instance ends once unused (graph-bench-connect#D3); absent, none. */
	lifetime?: Pick<
		InstanceLifetime,
		"pageOpened" | "pageClosed" | "verbStarted" | "verbEnded"
	>;
	/** Called once the stop route has answered. */
	onStopAsked: () => void;
}

const randomToken = () =>
	Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString("base64url");

export function servePage(options: PageServerOptions) {
	const { folder, port, secret } = options;
	const { records } = options.verbContext;
	const startedAt = new Date().toISOString();
	/** One-time tokens, each to its expiry; a session lives as long as this process (a restart resumes none). */
	const unusedTokens = new Map<string, number>();
	const sessions = new Set<string>();
	// The bundles are routed under paths no one can guess, and proxied to `/` only with a session.
	const pagePath = `/__page-${randomToken()}`;
	const linkUsedPath = `/__link-used-${randomToken()}`;
	const origin = `http://127.0.0.1:${port}`;

	const hostIsOurs = (request: Request) => {
		const host = request.headers.get("host");
		return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
	};
	const hasSession = (request: Request) => {
		// The browser sends every cookie set on 127.0.0.1, other ports' included: ours may come after any of them.
		const session = (request.headers.get("cookie") ?? "")
			.split(";")
			.map((pair) => pair.trim())
			.find((pair) => pair.startsWith(`${SESSION_COOKIE}=`))
			?.slice(SESSION_COOKIE.length + 1);
		return session !== undefined && sessions.has(session);
	};
	const fromSecretHolder = (request: Request) =>
		request.headers.get("authorization") === `Bearer ${secret}`;
	const bundled = async (path: string, status: number) => {
		const response = await fetch(`${origin}${path}`);
		return new Response(response.body, {
			status,
			headers: { "content-type": "text/html;charset=utf-8" },
		});
	};
	const refusedHost = () =>
		new Response("refused: unknown Host", { status: 403 });

	const instance = {
		port,
		startedAt,
		version: GBENCH_VERSION,
		sends: Lab.sendsOf(),
	};
	/** A read API route: our Host and a page session, else refused. */
	const forPage =
		<R extends Request>(answer: (request: R) => Response | Promise<Response>) =>
		(request: R) => {
			if (!hostIsOurs(request)) return refusedHost();
			if (!hasSession(request))
				return new Response("no session", { status: 401 });
			return answer(request);
		};

	/** The page's one write (experiments#D23): our Host, our Origin, a page session; no CORS. */
	const forPageWrite =
		(answer: (request: Request) => Response) => (request: Request) => {
			const from = request.headers.get("origin");
			if (from !== origin && from !== `http://localhost:${port}`)
				return new Response("refused: unknown Origin", { status: 403 });
			return forPage(answer)(request);
		};

	return Bun.serve({
		hostname: "127.0.0.1",
		port,
		development: false,
		routes: {
			[pagePath]: pageHtml,
			[linkUsedPath]: linkUsedHtml,
			"/": (request) => {
				if (!hostIsOurs(request)) return refusedHost();
				const token = new URL(request.url).searchParams.get("t");
				// large-state#D13: only a browser page load spends the token; a HEAD or a GET without
				// `Accept: text/html` (a link checker, a curl) is told so and leaves the link unspent.
				if (token !== null && !isBrowserPageLoad(request))
					return new Response(
						request.method === "HEAD"
							? null
							: "a graph-bench page link: open it in a browser\n",
						{ status: 200, headers: { "content-type": "text/plain" } },
					);
				if (token !== null) {
					const expiry = unusedTokens.get(token);
					unusedTokens.delete(token);
					if (expiry === undefined || expiry < Date.now())
						return bundled(linkUsedPath, 401);
					const session = randomToken();
					sessions.add(session);
					return new Response(null, {
						status: 302,
						headers: {
							location: "/",
							"set-cookie": `${SESSION_COOKIE}=${session}; HttpOnly; SameSite=Strict; Path=/`,
						},
					});
				}
				return hasSession(request)
					? bundled(pagePath, 200)
					: bundled(linkUsedPath, 401);
			},
			"/api/state": forPage(() =>
				Response.json(
					stateOf({
						records,
						instance,
						discovery: Discovery.open(records, options.verbContext),
					}),
				),
			),
			"/api/runs": forPage((request) =>
				runsResponse(records, new URL(request.url)),
			),
			"/api/runs/:graphId/:run": forPage((request: Bun.BunRequest<string>) =>
				runDetailResponse(
					records,
					request.params.graphId ?? "",
					request.params.run ?? "",
				),
			),
			"/api/runs/:graphId/:run/calls": forPage(
				(request: Bun.BunRequest<string>) =>
					callsResponse(records, request.params),
			),
			"/api/runs/:graphId/:run/client": forPage(
				(request: Bun.BunRequest<string>) =>
					clientResponse(records, request.params),
			),
			"/api/runs/:graphId/:run/cost": forPage(
				(request: Bun.BunRequest<string>) =>
					costResponse(records, request.params),
			),
			"/api/state/:graphId/:run": forPage((request: Bun.BunRequest<string>) =>
				stateViewResponse(records, request.params),
			),
			"/api/state/:graphId/:run/snapshot": forPage(
				(request: Bun.BunRequest<string>) =>
					stateSnapshotResponse(records, request.params, new URL(request.url)),
			),
			"/api/state/:graphId/:run/channel/:channel": forPage(
				(request: Bun.BunRequest<string>) =>
					channelLogResponse(records, request.params),
			),
			"/api/runs/:graphId/:run/cache": forPage(
				(request: Bun.BunRequest<string>) =>
					cacheResponse(records, request.params, new URL(request.url)),
			),
			"/api/runs/:graphId/:run/calls/:call": forPage(
				(request: Bun.BunRequest<string>) =>
					callDetailResponse(records, request.params),
			),
			"/api/runs/:graphId/:run/calls/:call/copy": forPage(
				(request: Bun.BunRequest<string>) =>
					copyResponse(records, request.params, new URL(request.url)),
			),
			"/api/labs": forPage(() => labsResponse(records)),
			"/api/labs/:name": forPage((request: Bun.BunRequest<string>) =>
				labResponse(records, request.params.name ?? ""),
			),
			"/api/labs/:name/variants/:variant/context": forPage(
				(request: Bun.BunRequest<string>) =>
					variantContextResponse(
						records,
						request.params.name ?? "",
						request.params.variant ?? "",
						new URL(request.url),
					),
			),
			"/api/graphs/:graphId/structure": forPage(
				async (request: Bun.BunRequest<string>) => {
					const graphId = request.params.graphId ?? "";
					// Live from the graph's server, never stored (see-graph#D6, #D25).
					// `?xray=0` draws each subgraph as one node; the default draws its insides (calls#D36).
					const xray = new URL(request.url).searchParams.get("xray") !== "0";
					const drawing = await Discovery.structure(
						Discovery.open(records, options.verbContext),
						graphId,
						{ xray },
					).catch(() => null);
					if (drawing === undefined)
						return new Response(`no graph ${graphId}`, { status: 404 });
					if (drawing === null)
						return new Response(`${graphId}'s server did not answer`, {
							status: 502,
						});
					return Response.json(drawing);
				},
			),
			"/api/experiments": forPage(() =>
				experimentsResponse(options.verbContext),
			),
			"/api/experiments/:id": forPage((request: Bun.BunRequest<string>) =>
				experimentResponse(options.verbContext, request.params.id ?? ""),
			),
			"/api/recordings": forPage(() => recordingsResponse(records)),
			// recording#D1: the page's Record button, the same switch as `gbench record on|off`
			"/api/record/on": {
				POST: forPageWrite(() => {
					Recording.start(options.verbContext);
					return Response.json(Recording.switchOf(records));
				}),
			},
			"/api/record/off": {
				POST: forPageWrite(() => {
					Recording.stop(options.verbContext);
					return Response.json(Recording.switchOf(records));
				}),
			},
			"/api/experiment/pause": {
				POST: forPageWrite(() => pauseResponse(options.verbContext, "pause")),
			},
			"/api/experiment/continue": {
				POST: forPageWrite(() =>
					pauseResponse(options.verbContext, "continue"),
				),
			},
			"/api/activity": forPage((request) =>
				activityResponse(records, new URL(request.url)),
			),
			"/api/live": (request, server) => {
				server.timeout(request, 0);
				return forPage((live: Request) => {
					// graph-bench-connect#D8: every open feed is one page keeping the instance alive
					options.lifetime?.pageOpened();
					return liveResponse(records, live, () =>
						options.lifetime?.pageClosed(),
					);
				})(request);
			},
			"/_instance/ping": (request) => {
				if (!fromSecretHolder(request))
					return new Response(null, { status: 401 });
				const ping: InstancePing = {
					folder,
					pid: process.pid,
					version: GBENCH_VERSION,
					sends: Lab.sendsOf(),
					authHeader: options.verbContext.authHeader !== undefined,
				};
				return Response.json(ping);
			},
			"/_instance/link": {
				POST: (request) => {
					if (!fromSecretHolder(request))
						return new Response(null, { status: 401 });
					const token = randomToken();
					unusedTokens.set(token, Date.now() + LINK_LIFETIME_MS);
					return Response.json({ link: `${origin}/?t=${token}` });
				},
			},
			"/_instance/verb/:verb": {
				POST: async (
					request: Bun.BunRequest<string>,
					server: Bun.Server<undefined>,
				) => {
					if (!fromSecretHolder(request))
						return new Response(null, { status: 401 });
					const verb = request.params.verb as VerbName;
					if (!VERB_NAMES.includes(verb))
						return new Response(`no verb ${verb}`, { status: 404 });
					// `run` and `wait` are held up to their bound (see-graph#D11): the CLI's own timeout ends the request.
					server.timeout(request, 0);
					// graph-bench-connect#D20: every verb, one-shot or held, is in progress until it answers
					options.lifetime?.verbStarted();
					try {
						const verbRequest = (await request.json()) as VerbRequest;
						await options.startAttached;
						return Response.json(
							await answerVerb(options.verbContext, verb, verbRequest),
						);
					} finally {
						options.lifetime?.verbEnded();
					}
				},
			},
			"/_instance/stop": {
				POST: (request) => {
					if (!fromSecretHolder(request))
						return new Response(null, { status: 401 });
					setTimeout(options.onStopAsked, 50);
					return Response.json({ stopping: true });
				},
			},
		},
		fetch(request) {
			return hostIsOurs(request)
				? new Response("not found", { status: 404 })
				: refusedHost();
		},
	});
}

/** large-state#D13: a GET asking for HTML, as a browser's page load does. */
function isBrowserPageLoad(request: Request): boolean {
	return (
		request.method === "GET" &&
		(request.headers.get("accept") ?? "").includes("text/html")
	);
}
