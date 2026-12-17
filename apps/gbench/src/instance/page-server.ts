// The instance's server (grounding#D9, #D12): the embedded page at a plain `http://localhost:<port>/` and every deep path,
// the read API and its live feed (see-graph#D25), and the CLI's own routes behind the instance's secret. 127.0.0.1 only;
// no token, session, Host or Origin check (index#1242 A, rule 0d: a local tool).
import {
	type InstancePing,
	VERB_NAMES,
	type VerbName,
	type VerbRequest,
} from "@graph-bench/contracts";
import pageHtml from "@graph-bench/page/src/index.html";
import { Discovery } from "../discovery";
import { Recording } from "../recording";
import { GBENCH_VERSION } from "../version";
import { answerVerb } from "./control-api";
import type { InstanceLifetime } from "./lifetime";
import {
	activityResponse,
	cacheResponse,
	calibratedResponse,
	calibrationResponse,
	callDetailResponse,
	callsResponse,
	channelLogResponse,
	clientResponse,
	comparisonResponse,
	comparisonsResponse,
	copyResponse,
	costResponse,
	experimentCalibrationLabelledResponse,
	experimentCalibrationResponse,
	experimentFoundResponse,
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

interface PageServerOptions {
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

export function servePage(options: PageServerOptions) {
	const { folder, port, secret } = options;
	const { records } = options.verbContext;
	const startedAt = new Date().toISOString();
	const fromSecretHolder = (request: Request) =>
		request.headers.get("authorization") === `Bearer ${secret}`;
	const instance = {
		port,
		startedAt,
		version: GBENCH_VERSION,
	};
	/** A read API route: open to the page, nothing to check (rule 0d). */
	const forPage =
		<R extends Request>(answer: (request: R) => Response | Promise<Response>) =>
		(request: R) =>
			answer(request);
	/** The page's writes (experiments#D23, recording#D1): plain POSTs, no CORS. */
	const forPageWrite = forPage;

	return Bun.serve({
		hostname: "127.0.0.1",
		port,
		// GBENCH_HOT (dev tooling): the page bundled again from source on each change, and reloaded in the open browser
		development: process.env.GBENCH_HOT ? { hmr: true } : false,
		routes: {
			// The page at `/` and at every deep path; unknown API and instance routes stay 404 below.
			"/": pageHtml,
			"/*": pageHtml,
			"/api/*": () => new Response("not found", { status: 404 }),
			"/_instance/*": () => new Response("not found", { status: 404 }),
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
			"/api/experiments/:id/comparisons": forPage(
				(request: Bun.BunRequest<string>) =>
					comparisonsResponse(options.verbContext, request.params.id ?? ""),
			),
			"/api/comparisons/:n": forPage((request: Bun.BunRequest<string>) =>
				comparisonResponse(options.verbContext, request.params.n ?? ""),
			),
			"/api/comparisons/:n/calibration": {
				GET: forPage((request: Bun.BunRequest<string>) =>
					calibrationResponse(options.verbContext, request.params.n ?? ""),
				),
				POST: forPageWrite((request: Bun.BunRequest<string>) =>
					calibratedResponse(
						options.verbContext,
						request.params.n ?? "",
						request,
					),
				),
			},
			// the route of before, for pages of 0.1.x
			"/api/comparisons/:n/picks": {
				GET: forPage((request: Bun.BunRequest<string>) =>
					calibrationResponse(options.verbContext, request.params.n ?? ""),
				),
				POST: forPageWrite((request: Bun.BunRequest<string>) =>
					calibratedResponse(
						options.verbContext,
						request.params.n ?? "",
						request,
					),
				),
			},
			"/api/experiments/:id/calibration": {
				GET: forPage((request: Bun.BunRequest<string>) =>
					experimentCalibrationResponse(
						options.verbContext,
						request.params.id ?? "",
					),
				),
				POST: forPageWrite((request: Bun.BunRequest<string>) =>
					experimentCalibrationLabelledResponse(
						options.verbContext,
						request.params.id ?? "",
						request,
					),
				),
			},
			"/api/experiments/:id/found": forPage((request: Bun.BunRequest<string>) =>
				experimentFoundResponse(
					options.verbContext,
					request.params.id ?? "",
					new URL(request.url),
				),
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
				activityResponse(options.verbContext, new URL(request.url)),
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
					...(process.env.GBENCH_BUILD
						? { build: process.env.GBENCH_BUILD }
						: {}),
					authHeader: options.verbContext.authHeader !== undefined,
				};
				return Response.json(ping);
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
		fetch() {
			return new Response("not found", { status: 404 });
		},
	});
}
