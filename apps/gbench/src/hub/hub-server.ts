// The hub's server (index slice #1242 §6): the index page and its routes, the ping and the stop. It lists, starts and
// relays; it never forwards a page, holds a key, writes a project's records or watches a server (§10). No GET changes
// anything, and every POST takes only JSON (T98).
import type { HubPing, OpeningProject } from "@graph-bench/contracts";
import indexHtml from "@graph-bench/page/src/hub/index.html";
import openingHtml from "@graph-bench/page/src/hub/opening.html";
import { INSTANCE_REACH_LIMIT_MS } from "../instance";
import { jsonPostOnly } from "../lib/json-post-only";
import { serveLoopback } from "../lib/loopback-serve";
import { GBENCH_VERSION } from "../lib/version";
import { projectsExperiments } from "./experiments";
import {
	type ActionDeps,
	deleteHome,
	openProject,
	openState,
	purgeOlder,
	startOpening,
} from "./hub-actions";
import { homeMarkOf } from "./hub-record";
import { listProjects } from "./projects";

interface HubServerOptions {
	benchHome: string;
	port: number;
	deps: ActionDeps;
	onStopAsked: () => void;
}

async function bodyOf(request: Request): Promise<Record<string, unknown>> {
	try {
		return (await request.json()) as Record<string, unknown>;
	} catch {
		return {};
	}
}

const text = (body: string, status: number) =>
	new Response(body, {
		status,
		headers: { "content-type": "text/plain; charset=utf-8" },
	});

/** How long the opening page waits on a start: as long as a command takes to reach its instance, and a margin. */
const OPENING_LIMIT_MS = INSTANCE_REACH_LIMIT_MS + 10_000;
/** Where the opening page's bundle is served, read once an address to write a project into it. */
const OPENING_PAGE = "/_hub/opening";

export function serveHubPage(options: HubServerOptions) {
	const { benchHome, deps } = options;
	const openingBundles = new WeakMap<Bun.Server<undefined>, string>();
	/** The opening page with the project written in, so that its first paint names it. */
	// Read from the server asked, one for each loopback address: only the one that served a page serves its scripts (OP-1).
	// By that server's own address, never the request's Host: a DNS-rebinding page would get its HTML cached (T96 #5).
	const openingPage = async (
		project: Omit<OpeningProject, "limitMs">,
		asked: Bun.Server<undefined>,
	) => {
		const opening =
			openingBundles.get(asked) ??
			(await (await fetch(new URL(OPENING_PAGE, asked.url))).text());
		openingBundles.set(asked, opening);
		const data = JSON.stringify({ ...project, limitMs: OPENING_LIMIT_MS });
		return new Response(
			opening.replace(
				"</head>",
				`<script id="opening" type="application/json">${data.replaceAll("<", "\\u003c")}</script></head>`,
			),
			{ headers: { "content-type": "text/html; charset=utf-8" } },
		);
	};
	return serveLoopback({
		port: options.port,
		development: false,
		routes: {
			"/": indexHtml,
			[OPENING_PAGE]: openingHtml,
			"/api/open/:key": {
				GET: (request: Bun.BunRequest<string>) =>
					Response.json(openState(request.params.key ?? "")),
				POST: jsonPostOnly((request: Bun.BunRequest<string>) =>
					Response.json(
						startOpening(benchHome, request.params.key ?? "", deps),
					),
				),
			},
			"/api/projects": async () =>
				Response.json(await listProjects(benchHome, deps)),
			"/api/experiments": () => Response.json(projectsExperiments(benchHome)),
			"/open/:key": async (
				request: Bun.BunRequest<string>,
				asked: Bun.Server<undefined>,
			) => {
				const home = new URL(request.url).searchParams.get("home");
				if (home && home !== homeMarkOf(benchHome))
					return text(
						`this link is of another home of the bench than ${benchHome}, whose index this is: run gbench in its project to open it`,
						404,
					);
				const outcome = await openProject(
					benchHome,
					request.params.key ?? "",
					deps,
				);
				if ("redirect" in outcome)
					return Response.redirect(outcome.redirect, 302);
				if ("notFound" in outcome) return text(outcome.notFound, 404);
				return openingPage(outcome.opening, asked);
			},
			"/api/purge": {
				POST: jsonPostOnly(async (request: Request) => {
					const body = await bodyOf(request);
					const answer = await purgeOlder(
						benchHome,
						typeof body.olderThan === "string" ? body.olderThan : "",
						typeof body.key === "string" ? body.key : undefined,
						deps,
					);
					return "refused" in answer
						? text(answer.refused, 400)
						: Response.json(answer);
				}),
			},
			"/api/delete-home": {
				POST: jsonPostOnly(async (request: Request) => {
					const body = await bodyOf(request);
					const outcome = await deleteHome(
						benchHome,
						typeof body.key === "string" ? body.key : "",
						deps,
					);
					return "error" in outcome
						? text(outcome.error, 409)
						: Response.json(outcome);
				}),
			},
			"/_hub/ping": () => {
				const ping: HubPing = {
					version: GBENCH_VERSION,
					pid: process.pid,
					home: benchHome,
					...(process.env.GBENCH_BUILD
						? { build: process.env.GBENCH_BUILD }
						: {}),
				};
				return Response.json(ping);
			},
			"/_hub/stop": {
				POST: jsonPostOnly(() => {
					setTimeout(options.onStopAsked, 50);
					return Response.json({ stopping: true });
				}),
			},
		},
		fetch() {
			return text("not found", 404);
		},
	});
}
