// The machinery's own server, on a loopback port the system picks: the CLI's routes behind the instance's secret, which
// a command goes to straight, and what the page's thread (`page/`) hands on to it: a lab's Run, a calibration label, a
// graph drawn by its server. No page read is answered here (page-apart#D1). No token, session, Host or Origin check
// (index#1242 A, rule 0d: a local tool); every POST takes only JSON (T98).
import {
	type InstancePing,
	VERB_LINES,
	VERB_NAMES,
	type VerbAnswer,
	type VerbLine,
	type VerbName,
	type VerbRequest,
} from "@graph-bench/contracts";
import { withOtherMethodsRefused } from "../lib/allowed-methods";
import { jsonPostOnly } from "../lib/json-post-only";
import { processFaultLine } from "../lib/process-fault";
import { GBENCH_VERSION } from "../lib/version";
import { calibrationActedResponse } from "./calibration-route";
import { Checkouts, type CheckoutUse } from "./checkouts";
import { answerVerb } from "./control-api";
import { graphStructureResponse } from "./graph-structure-route";
import { labRunResponse } from "./lab-run-route";
import type { InstanceLifetime } from "./lifetime";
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

export interface MachineryServerOptions {
	folder: string;
	/** Its own port; none, one the system picks. */
	port?: number;
	secret: string;
	/** The project's own context, the page's. */
	verbContext: InstanceContext;
	/** The checkouts served, each verb answered in its own; none, every verb is the page context's. */
	checkouts?: Checkouts;
	/** Told of every verb, so the instance ends once unused (graph-bench-connect#D3); absent, none. */
	lifetime?: Pick<InstanceLifetime, "verbStarted" | "verbEnded">;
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

export function serveMachinery(options: MachineryServerOptions) {
	const { folder, secret } = options;
	const { records } = options.verbContext;
	const checkouts =
		options.checkouts ??
		new Checkouts(options.verbContext, () => ({
			stop: () => undefined,
			startAttached: Promise.resolve(),
		}));
	const fromSecretHolder = (request: Request) =>
		request.headers.get("authorization") === `Bearer ${secret}`;
	return Bun.serve({
		hostname: "127.0.0.1",
		port: options.port ?? 0,
		development: false,
		routes: withOtherMethodsRefused({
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
			"/api/graphs/:graphId/structure": (
				request: Bun.BunRequest<string>,
				server: Bun.Server<undefined>,
			) => {
				// as long as the graph's server takes to draw it
				server.timeout(request, 0);
				return graphStructureResponse(records, checkouts, request);
			},
			// node-replay#D14: the Calibration screen's labels, the page's one write besides Record
			"/api/experiments/:n/calibration": {
				POST: jsonPostOnly((request: Bun.BunRequest<string>) =>
					calibrationActedResponse(records, request.params.n, request),
				),
			},
			"/_instance/ping": (request: Request) => {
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
		}),
		fetch() {
			return new Response("not found", { status: 404 });
		},
	});
}
