// The dev viewer (dev tooling, never shipped): the bench's read API over a scratch snapshot of one records folder, and the
// page with hot reload, on 127.0.0.1 with no token. Read-only by construction: the source folder is touched only by
// source.ts (a read-only connection or plain file reads); no verb, no resend, no run, no attach, no probe of any
// Agent Server (port 2024 included) exists in this server, and it never imports the instance's own server.
// Run by dev.ts: `bun tools/dev-field/viewer.ts <records folder> <port> <scratch folder>`.
import { existsSync } from "node:fs";
import { join } from "node:path";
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
	runDetailResponse,
	runsResponse,
	stateOf,
	stateSnapshotResponse,
	stateViewResponse,
	variantContextResponse,
} from "../../apps/gbench/src/instance/read-api";
import { GBENCH_VERSION } from "../../apps/gbench/src/version";
import { FOLLOW_INTERVAL_MS, follow } from "./follower";
import pageHtml from "./page/index.html";

const [sourceFolder, portText, scratch] = process.argv.slice(2);
if (!sourceFolder || !portText || !scratch)
	throw new Error("usage: viewer.ts <records folder> <port> <scratch folder>");
if (!existsSync(join(sourceFolder, "records.sqlite")))
	throw new Error(`no records.sqlite in ${sourceFolder}`);
const port = Number(portText);

const follower = await follow({
	source: sourceFolder,
	scratch,
	name: "viewer",
});
const { records } = follower;
setInterval(() => {
	follower.poll().catch((error) => {
		console.error(`dev-field: snapshot failed, keeping the last: ${error}`);
	});
}, FOLLOW_INTERVAL_MS);

const startedAt = new Date().toISOString();
const clock = () => new Date();
// What the experiment readers are given: our snapshot's records, and no key (nothing is sent from here).
const context = { folder: sourceFolder, clock, authHeader: undefined, records };
const hostIsOurs = (request: Request) =>
	[`127.0.0.1:${port}`, `localhost:${port}`].includes(
		request.headers.get("host") ?? "",
	);
const get =
	<R extends Request>(answer: (request: R) => Response | Promise<Response>) =>
	(request: R) =>
		hostIsOurs(request)
			? answer(request)
			: new Response("refused: unknown Host", { status: 403 });
type Req = Bun.BunRequest<string>;

const server = Bun.serve({
	hostname: "127.0.0.1",
	port,
	// Hot reload of the page: Bun's HTML bundler watches apps/page/src and pushes a change to the browser.
	development: { hmr: true, console: false },
	routes: {
		"/": pageHtml,
		"/__dev-field.json": get(() =>
			Response.json({ mode: "viewer", folder: sourceFolder }),
		),
		"/api/state": get(() =>
			Response.json(
				stateOf({
					records,
					instance: { port, startedAt, version: GBENCH_VERSION },
					// No discovery: nothing is attached, probed or reached from the viewer.
					discovery: { assistantOf: () => undefined },
				}),
			),
		),
		"/api/runs": get((request) => runsResponse(records, new URL(request.url))),
		"/api/runs/:graphId/:run": get((r: Req) =>
			runDetailResponse(records, r.params.graphId ?? "", r.params.run ?? ""),
		),
		"/api/runs/:graphId/:run/calls": get((r: Req) =>
			callsResponse(records, r.params),
		),
		"/api/runs/:graphId/:run/client": get((r: Req) =>
			clientResponse(records, r.params),
		),
		"/api/runs/:graphId/:run/cost": get((r: Req) =>
			costResponse(records, r.params),
		),
		"/api/state/:graphId/:run": get((r: Req) =>
			stateViewResponse(records, r.params),
		),
		"/api/state/:graphId/:run/snapshot": get((r: Req) =>
			stateSnapshotResponse(records, r.params, new URL(r.url)),
		),
		"/api/state/:graphId/:run/channel/:channel": get((r: Req) =>
			channelLogResponse(records, r.params),
		),
		"/api/runs/:graphId/:run/cache": get((r: Req) =>
			cacheResponse(records, r.params, new URL(r.url)),
		),
		"/api/runs/:graphId/:run/calls/:call": get((r: Req) =>
			callDetailResponse(records, r.params),
		),
		"/api/runs/:graphId/:run/calls/:call/copy": get((r: Req) =>
			copyResponse(records, r.params, new URL(r.url)),
		),
		"/api/labs": get(() => labsResponse(records)),
		"/api/labs/:name": get((r: Req) =>
			labResponse(records, r.params.name ?? ""),
		),
		"/api/labs/:name/variants/:variant/context": get((r: Req) =>
			variantContextResponse(
				records,
				r.params.name ?? "",
				r.params.variant ?? "",
				new URL(r.url),
			),
		),
		// A graph's drawing comes live from its Agent Server: the viewer reaches none.
		"/api/graphs/:graphId/structure": get(
			() => new Response("the dev viewer reaches no server", { status: 502 }),
		),
		"/api/experiments": get(() => experimentsResponse(context)),
		"/api/experiments/:id": get((r: Req) =>
			experimentResponse(context, r.params.id ?? ""),
		),
		"/api/activity": get((request) =>
			activityResponse(records, new URL(request.url)),
		),
		"/api/live": (request, srv) => {
			srv.timeout(request, 0);
			return get((live: Request) => liveResponse(records, live))(request);
		},
	},
	fetch: () => new Response("not found", { status: 404 }),
});

// Ready line for the supervisor.
console.log(
	`dev viewer listening on 127.0.0.1:${server.port} (${follower.mode() ?? "no"} snapshot of ${sourceFolder})`,
);
