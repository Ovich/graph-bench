// The instance's server (grounding#D9, #D12): the embedded page at a plain `http://localhost:<port>/` and every deep path,
// the read API and its live feed (see-graph#D25), and the CLI's own routes behind the instance's secret. 127.0.0.1 only;
// no token, session, Host or Origin check (index#1242 A, rule 0d: a local tool); every POST takes only JSON (T98).
import {
	type InstancePing,
	isReplayName,
	replayIdOf,
	VERB_LINES,
	VERB_NAMES,
	type VerbAnswer,
	type VerbLine,
	type VerbName,
	type VerbRequest,
} from "@graph-bench/contracts";
import pageHtml from "@graph-bench/page/src/index.html";
import { Discovery, startPort } from "../discovery";
import { Experiment } from "../experiment";
import { forAnyMethod } from "../lib/allowed-methods";
import { jsonPostOnly } from "../lib/json-post-only";
import { serveLoopback } from "../lib/loopback-serve";
import { processFaultLine } from "../lib/process-fault";
import { GBENCH_VERSION } from "../lib/version";
import { isSameStructure, Records } from "../records";
import { Runs } from "../runs";
import {
	calibrationActedResponse,
	calibrationResponse,
} from "./calibration-route";
import { Checkouts, type CheckoutUse } from "./checkouts";
import { pageCliStatusOf } from "./cli-status";
import {
	comparisonDetailResponse,
	pairDetailResponse,
	replayPairResponse,
	versionDiffResponse,
	versionReplaysResponse,
} from "./comparison-route";
import { answerVerb } from "./control-api";
import { experimentsOverviewResponse } from "./experiments-route";
import type { InstanceLifetime } from "./lifetime";
import {
	activityResponse,
	cacheResponse,
	callDetailResponse,
	callsResponse,
	channelLogResponse,
	clientResponse,
	commandOutputResponse,
	commandsResponse,
	copyResponse,
	costResponse,
	labCopyResponse,
	labResponse,
	labRunResponse,
	labsResponse,
	liveResponse,
	rangeResponse,
	runDetailResponse,
	runsResponse,
	stateHeadResponse,
	stateOf,
	stateSnapshotResponse,
	stateViewResponse,
	storeResponse,
} from "./read-api";
import type { InstanceContext } from "./verb-routes";

/** What a stop is asked for: a checkout that leaves, or a build that replaces this one; neither, the stop itself. */
export interface StopAsked {
	checkout?: string;
	isReplacing?: boolean;
}
export interface StopAnswer {
	stopping: boolean;
	/** Why it stays: the other checkouts that use it. */
	usedBy?: CheckoutUse[];
	/** Why it stays for now: the checkouts whose work a replacement would cut. */
	sending?: string[];
}

interface PageServerOptions {
	folder: string;
	port: number;
	secret: string;
	/** The project's own context, the page's. */
	verbContext: InstanceContext;
	/** The checkouts served, each verb answered in its own; none, every verb is the page context's. */
	checkouts?: Checkouts;
	/** Told of every page's feed and every verb, so the instance ends once unused (graph-bench-connect#D3); absent, none. */
	lifetime?: Pick<
		InstanceLifetime,
		"pageOpened" | "pageClosed" | "verbStarted" | "verbEnded"
	>;
	/** Called once the stop route has answered. */
	onStopAsked: () => void;
}

/** A verb's lines as they are said, then its answer; a caller gone meanwhile leaves the verb to its end. */
function verbLines(
	answered: (say: (line: string) => void) => Promise<VerbAnswer>,
): ReadableStream<Uint8Array> {
	return new ReadableStream({
		async start(controller) {
			const write = (line: VerbLine) => {
				try {
					controller.enqueue(
						new TextEncoder().encode(`${JSON.stringify(line)}\n`),
					);
				} catch {
					// its caller is gone
				}
			};
			write({ answer: await answered((say) => write({ say })) });
			try {
				controller.close();
			} catch {
				// closed with its caller
			}
		},
	});
}

export function servePage(options: PageServerOptions) {
	const { folder, port, secret } = options;
	const { records } = options.verbContext;
	const checkouts =
		options.checkouts ??
		new Checkouts(options.verbContext, () => ({
			stop: () => undefined,
			startAttached: Promise.resolve(),
		}));
	const startedAt = new Date().toISOString();
	const fromSecretHolder = (request: Request) =>
		request.headers.get("authorization") === `Bearer ${secret}`;
	const instance = {
		port,
		startedAt,
		version: GBENCH_VERSION,
		...(process.env.GBENCH_BUILD ? { build: process.env.GBENCH_BUILD } : {}),
	};
	/** A read API route: open to the page, nothing to check (rule 0d); never cut while it is at work: every run ever, first read, takes longer than a server waits; a
	 * pair waits for the project's readers, each up to its own limit (F19). */
	const forPage =
		<R extends Request>(answer: (request: R) => Response | Promise<Response>) =>
		(request: R, server: Bun.Server<undefined>) => {
			server.timeout(request, 0);
			return answer(request);
		};
	/** What the page reads of experiment `n`, its versions read and written in its own numbering (T16). */
	const ownNumbers = async (
		n: string | number | undefined,
		answer: (
			kept: (typed: string | undefined) => string,
			/** As that experiment sees them, several being open. */
			records: Records,
		) => Response | Promise<Response>,
	): Promise<Response> => {
		const its = Records.forExperiment(
			records,
			records.experiments.get(Number(n)),
		);
		const numbers = Experiment.versionNumbers(its, Number(n));
		const response = await answer((typed) => numbers.kept(typed ?? ""), its);
		if (!response.ok) return response;
		return new Response(numbers.shown(await response.text()), {
			status: response.status,
			headers: response.headers,
		});
	};
	/** What `run` names: a run of the project, or a replay, its version in its experiment's own numbering (`replayNameOf`). */
	const withRun = (
		run: string | undefined,
		answer: (records: Records, run?: string) => Response | Promise<Response>,
	): Response | Promise<Response> => {
		const id = replayIdOf(run ?? "");
		if (!id) return answer(records, run);
		const [experiment = "", caseName, version = "", place] = id.split("/");
		const n = Number(experiment.replace("exp:", ""));
		const seen = Records.forExperiment(records, records.experiments.get(n));
		const kept = Experiment.versionNumbers(seen, n).kept(version);
		// named as asked: what it holds is its own words, no version's name in them written over
		const its = Runs.withReplay(
			seen,
			[experiment, caseName, kept, place].join("/"),
			run,
		);
		return its
			? answer(its.records, its.run.name)
			: new Response(`no replay ${id}`, { status: 404 });
	};
	/** A run's own answer, or a replay's. */
	const ofRun = (
		answer: (
			records: Records,
			params: Record<string, string>,
			url: URL,
		) => Response | Promise<Response>,
	) =>
		forPage(({ params, url }: Bun.BunRequest<string>) =>
			withRun(params.run, (records, run = "") =>
				answer(records, { ...params, run }, new URL(url)),
			),
		);
	const experimentOfComparison = (n: string | undefined) =>
		records.comparisons.get(Number(n))?.setup.experiment;

	return serveLoopback({
		port,
		// GBENCH_HOT (dev tooling): the page bundled again from source on each change, and reloaded in the open browser
		development: process.env.GBENCH_HOT ? { hmr: true } : false,
		routes: {
			// The page at `/` and at every deep path; unknown API and instance routes stay 404 below.
			"/": pageHtml,
			"/*": pageHtml,
			"/api/*": forAnyMethod(() => new Response("not found", { status: 404 })),
			"/_instance/*": forAnyMethod(
				() => new Response("not found", { status: 404 }),
			),
			"/api/state": forPage(async () => {
				await checkouts.checked();
				const { servers } = checkouts.page.records;
				return Response.json({
					...stateOf({
						records,
						instance,
						attached: checkouts.contexts().map((each) => ({
							records: each.records,
							discovery: Discovery.open(each.records, each),
						})),
						...(servers.list().length === 0 && {
							startPort: await startPort(servers),
						}),
					}),
					// T126: the page's one status source, the CLI's own lines
					status: pageCliStatusOf(checkouts),
				});
			}),
			"/api/runs": forPage((request) =>
				runsResponse(records, new URL(request.url)),
			),
			"/api/range/:view": forPage(({ params, url }: Bun.BunRequest<string>) => {
				const asked = new URL(url);
				const replay = asked.searchParams.get("replay");
				if (replay !== null && !isReplayName(replay))
					return new Response(`no replay ${replay}`, { status: 404 });
				return withRun(replay ?? undefined, (records, replay) =>
					rangeResponse(records, params.view ?? "", asked, replay),
				);
			}),
			"/api/runs/:graphId/:run": ofRun((records, { graphId = "", run = "" }) =>
				runDetailResponse(records, graphId, run),
			),
			"/api/runs/:graphId/:run/calls": ofRun(callsResponse),
			"/api/runs/:graphId/:run/client": ofRun(clientResponse),
			"/api/runs/:graphId/:run/cost": ofRun(costResponse),
			"/api/runs/:graphId/:run/store": ofRun(storeResponse),
			"/api/state/:graphId/:run": ofRun(stateViewResponse),
			"/api/state/:graphId/:run/head": ofRun(stateHeadResponse),
			"/api/state/:graphId/:run/snapshot": ofRun(stateSnapshotResponse),
			"/api/state/:graphId/:run/channel/:channel": ofRun(channelLogResponse),
			"/api/runs/:graphId/:run/cache": ofRun(cacheResponse),
			"/api/runs/:graphId/:run/calls/:call": ofRun(callDetailResponse),
			"/api/runs/:graphId/:run/calls/:call/copy": ofRun(copyResponse),
			"/api/labs": forPage(() => labsResponse(records)),
			"/api/labs/:name": forPage((request: Bun.BunRequest<string>) =>
				labResponse(records, request.params.name ?? ""),
			),
			"/api/labs/:name/copy": forPage((request: Bun.BunRequest<string>) =>
				labCopyResponse(
					records,
					request.params.name ?? "",
					new URL(request.url),
				),
			),
			// call-lab#D7: the page's Run, a lab's send with the app's own key
			"/api/labs/:name/run": {
				POST: jsonPostOnly((request: Bun.BunRequest<string>) =>
					labRunResponse(
						options.verbContext,
						request.params.name ?? "",
						request,
					),
				),
			},
			"/api/graphs/:graphId/structure": forPage(
				async (request: Bun.BunRequest<string>) => {
					const graphId = request.params.graphId ?? "";
					// Live from the graph's server (see-graph#D6, #D25), else as last kept; a run asks for its own by `at`.
					// `?xray=0` draws each subgraph as one node; the default draws its insides (calls#D36).
					const asked = new URL(request.url).searchParams;
					const xray = asked.get("xray") !== "0";
					const at = asked.get("at") ?? undefined;
					const kept = records.structures.at(graphId, { xray, at });
					const fromRecords = () => Response.json({ ...kept, from: "records" });
					const served = checkouts
						.contexts()
						.map((each) => Discovery.open(each.records, each));
					const holder =
						served.find((each) => each.graphRow(graphId)?.state === "up") ??
						served.find((each) => each.graphRow(graphId));
					if (kept && (at || holder?.graphRow(graphId)?.state !== "up"))
						return fromRecords();
					const drawing = await Discovery.structure(
						holder ?? (served[0] as (typeof served)[number]),
						graphId,
						{ xray },
					).catch(() => null);
					if (!drawing && kept) return fromRecords();
					if (drawing === undefined)
						return new Response(
							holder
								? `no graph server serves ${graphId}`
								: `no graph ${graphId}`,
							{ status: 404 },
						);
					if (drawing === null)
						return new Response(`${graphId}'s server did not answer`, {
							status: 502,
						});
					const isAsKept = kept && isSameStructure(kept, drawing);
					// changed under a server that never went: kept from now
					if (!isAsKept) void holder?.recordStructures([graphId]);
					return Response.json({
						...drawing,
						from: "server",
						...(isAsKept ? { since: kept.since } : {}),
					});
				},
			),
			// node-replay T10: the overview; read-only
			"/api/experiments": forPage(() => experimentsOverviewResponse(records)),
			// a version before any judge was asked: its replays beside the original's
			"/api/experiments/:n/versions/:version": forPage(
				({ params }: Bun.BunRequest<string>) =>
					ownNumbers(params.n, (kept, records) =>
						versionReplaysResponse(records, params.n, kept(params.version)),
					),
			),
			"/api/experiments/:n/versions/:version/pairs/:pair": forPage(
				({ params }) =>
					ownNumbers(params.n, (kept, records) =>
						replayPairResponse(
							records,
							params.n,
							kept(params.version),
							params.pair,
						),
					),
			),
			// its final check, before its judges are asked
			"/api/experiments/:n/versions/:version/confirmation": forPage(
				({ params }: Bun.BunRequest<string>) =>
					ownNumbers(params.n, (kept, records) =>
						versionReplaysResponse(
							records,
							params.n,
							kept(params.version),
							true,
						),
					),
			),
			"/api/experiments/:n/versions/:version/confirmation/pairs/:pair": forPage(
				({ params }: Bun.BunRequest<string>) =>
					ownNumbers(params.n, (kept, records) =>
						replayPairResponse(
							records,
							params.n,
							kept(params.version),
							params.pair,
							true,
						),
					),
			),
			"/api/experiments/:n/versions/:version/diff": forPage(
				({ params }: Bun.BunRequest<string>) =>
					ownNumbers(params.n, (kept, records) =>
						versionDiffResponse(records, params.n, kept(params.version)),
					),
			),
			// node-replay#D14: the Calibration screen's labels, the page's one write besides Record
			"/api/experiments/:n/calibration": {
				GET: forPage(({ params }: Bun.BunRequest<string>) =>
					ownNumbers(params.n, (_, records) =>
						calibrationResponse(records, params.n),
					),
				),
				POST: jsonPostOnly((request: Bun.BunRequest<string>) =>
					calibrationActedResponse(records, request.params.n, request),
				),
			},
			// node-replay T11: the comparison detail, its pairs; read-only
			"/api/comparisons/:n": forPage(({ params }: Bun.BunRequest<string>) =>
				ownNumbers(experimentOfComparison(params.n), (_, records) =>
					comparisonDetailResponse(records, params.n),
				),
			),
			"/api/comparisons/:n/pairs/:pair": forPage(({ params }) =>
				ownNumbers(experimentOfComparison(params.n), (_, records) =>
					pairDetailResponse(records, params.n, params.pair),
				),
			),
			"/api/activity": forPage((request) =>
				activityResponse(options.verbContext, new URL(request.url)),
			),
			"/api/commands": forPage(() => commandsResponse(options.verbContext)),
			"/api/commands/:id": forPage(({ params }: Bun.BunRequest<string>) =>
				commandOutputResponse(options.verbContext, params.id ?? ""),
			),
			"/api/live": forPage((live) => {
				// graph-bench-connect#D8: every open feed is one page keeping the instance alive
				options.lifetime?.pageOpened();
				return liveResponse(records, live, () =>
					options.lifetime?.pageClosed(),
				);
			}),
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
					...(processFaultLine() ? { fault: processFaultLine() } : {}),
				};
				return Response.json(ping);
			},
			"/_instance/verb/:verb": {
				POST: jsonPostOnly(
					async (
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
						const answered = async (say?: (line: string) => void) => {
							try {
								const verbRequest = (await request.json()) as VerbRequest;
								return await checkouts.answer(
									verbRequest.folder,
									verb,
									(context) =>
										answerVerb(
											say ? { ...context, say } : context,
											verb,
											verbRequest,
										),
								);
							} finally {
								options.lifetime?.verbEnded();
							}
						};
						return request.headers.get("accept") === VERB_LINES
							? new Response(verbLines(answered))
							: Response.json(await answered());
					},
				),
			},
			"/_instance/stop": {
				POST: jsonPostOnly(async (request: Request) => {
					if (!fromSecretHolder(request))
						return new Response(null, { status: 401 });
					const asked = (await request.json().catch(() => ({}))) as StopAsked;
					await checkouts.checked();
					const answer: StopAnswer = asked.isReplacing
						? { stopping: false, sending: checkouts.sending() }
						: {
								stopping: false,
								usedBy: asked.checkout ? checkouts.leave(asked.checkout) : [],
							};
					if (answer.sending?.length || answer.usedBy?.length)
						return Response.json(answer);
					if (!asked.isReplacing) checkouts.leaveAll();
					setTimeout(options.onStopAsked, 50);
					return Response.json({ stopping: true });
				}),
			},
		},
		fetch() {
			return new Response("not found", { status: 404 });
		},
	});
}
