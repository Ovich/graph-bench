// The hub's server (index slice #1242 §6): the index page and its routes, the ping and the stop. It lists, starts and
// relays; it never forwards a page, holds a key, writes a project's records or watches a server (§10).
import type { HubPing } from "@graph-bench/contracts";
import indexHtml from "@graph-bench/page/src/hub/index.html";
import { GBENCH_VERSION } from "../version";
import { projectsExperiments } from "./experiments";
import {
	type ActionDeps,
	deleteHome,
	openProject,
	purgeOlder,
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

export function serveHubPage(options: HubServerOptions) {
	const { benchHome, deps } = options;
	return Bun.serve({
		hostname: "127.0.0.1",
		port: options.port,
		development: false,
		routes: {
			"/": indexHtml,
			"/api/projects": async () =>
				Response.json(await listProjects(benchHome, deps)),
			"/api/experiments": () => Response.json(projectsExperiments(benchHome)),
			"/open/:key": async (request: Bun.BunRequest<string>) => {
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
				return text(`could not open it: ${outcome.failed}`, 503);
			},
			"/api/purge": {
				POST: async (request) => {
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
				},
			},
			"/api/delete-home": {
				POST: async (request) => {
					const body = await bodyOf(request);
					const outcome = await deleteHome(
						benchHome,
						typeof body.key === "string" ? body.key : "",
						deps,
					);
					return "error" in outcome
						? text(outcome.error, 409)
						: Response.json(outcome);
				},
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
				POST: () => {
					setTimeout(options.onStopAsked, 50);
					return Response.json({ stopping: true });
				},
			},
		},
		fetch() {
			return text("not found", 404);
		},
	});
}
