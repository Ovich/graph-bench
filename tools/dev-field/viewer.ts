// The dev viewer (dev tooling, never shipped): the page's own routes over a scratch snapshot of one records folder, and the
// page with hot reload, on 127.0.0.1 with no token. Read-only by construction: the source folder is touched only by
// source.ts (a read-only connection or plain file reads); no verb, no resend, no run, no attach, no probe of any
// Agent Server (port 2024 included) exists in this server, and it never imports the instance's own server.
// Run by dev.ts: `bun tools/dev-field/viewer.ts <records folder> <port> <scratch folder>`.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { benchFieldsOf } from "../../apps/gbench/src/instance/bench-fields";
import { GBENCH_VERSION } from "../../apps/gbench/src/lib/version";
import { answersFrom } from "../../apps/gbench/src/page/answers";
import { benchRoutes } from "../../apps/gbench/src/page/bench-routes";
import { labRoutes } from "../../apps/gbench/src/page/lab-routes";
import { liveRoutes } from "../../apps/gbench/src/page/live-routes";
import { recordedStateOf } from "../../apps/gbench/src/page/recorded-state";
import { runRoutes } from "../../apps/gbench/src/page/run-routes";
import { FOLLOW_INTERVAL_MS, follow } from "./follower";
import pageHtml from "./page/index.html";

const [sourceFolder, portText, scratch] = process.argv.slice(2);
if (!sourceFolder || !portText || !scratch)
	throw new Error("usage: viewer.ts <records folder> <port> <scratch folder>");
if (!existsSync(join(sourceFolder, "records.sqlite")))
	throw new Error(`no records.sqlite in ${sourceFolder}`);
const port = Number(portText);

const follower = follow({ source: sourceFolder, scratch, name: "viewer" });
const { records } = follower;
setInterval(() => {
	try {
		follower.poll();
	} catch (error) {
		console.error(`dev-field: snapshot failed, keeping the last: ${error}`);
	}
}, FOLLOW_INTERVAL_MS);

const startedAt = new Date().toISOString();
// What the page's own routes answer from: our snapshot's records. Nothing is sent from here.
const answers = answersFrom(records);

const server = Bun.serve({
	hostname: "127.0.0.1",
	port,
	// Hot reload of the page: Bun's HTML bundler watches apps/page/src and pushes a change to the browser.
	development: { hmr: true, console: false },
	routes: {
		"/": pageHtml,
		"/__dev-field.json": () =>
			Response.json({ mode: "viewer", folder: sourceFolder }),
		"/api/state": answers.forPage(() =>
			Response.json({
				...benchFieldsOf({
					records,
					// No discovery: nothing is attached, probed or reached from the viewer.
					discovery: { assistantOf: () => undefined },
				}),
				instance: { port, startedAt, version: GBENCH_VERSION },
				...recordedStateOf(records),
			}),
		),
		...benchRoutes(answers),
		...labRoutes(answers),
		...liveRoutes(answers, { onPagesOpen: () => {} }),
		...runRoutes(answers),
		// A graph's drawing comes live from its Agent Server: the viewer reaches none.
		"/api/graphs/:graphId/structure": () =>
			new Response("the dev viewer reaches no server", { status: 502 }),
	},
	fetch: () => new Response("not found", { status: 404 }),
});

// Ready line for the supervisor.
console.log(
	`dev viewer listening on 127.0.0.1:${server.port} (${follower.mode() ?? "no"} snapshot of ${sourceFolder})`,
);
