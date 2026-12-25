// R14: a run whose thread is still busy never reads success; R17: a run made while the instance was down is recorded.
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freeLoopbackPort } from "../lib/free-port";
import { Records } from "../records";
import { OBSERVED_SINCE_KEY } from "./consts";
import { FolderRuns } from "./folder-runs";
import { runEndingOf } from "./followed-runs";

// a port the system gives: two suites at once never share one
const port = freeLoopbackPort();
const url = `http://127.0.0.1:${port}`;
const threadState = { status: "busy" };
const threadId = "thread-1";
const fakeServer = Bun.serve({
	hostname: "127.0.0.1",
	port,
	fetch(request) {
		const path = new URL(request.url).pathname;
		const thread = {
			thread_id: threadId,
			status: threadState.status,
			created_at: "2026-12-04T10:00:00Z",
			updated_at: "2026-12-04T10:00:05Z",
			metadata: { graph_id: "review_js" },
		};
		if (path === "/threads/search") return Response.json([thread]);
		const run = {
			run_id: "run-1",
			thread_id: threadId,
			assistant_id: "assistant-review",
			status: "success",
			created_at: "2026-12-04T10:00:01Z",
			updated_at: "2026-12-04T10:00:05Z",
			metadata: { started_by: "the developer's app" },
		};
		if (path === `/threads/${threadId}/runs`) return Response.json([run]);
		if (path === `/threads/${threadId}/runs/run-1`) return Response.json(run);
		if (path === `/threads/${threadId}`) return Response.json(thread);
		if (path === `/threads/${threadId}/state`)
			return Response.json({
				values: {},
				next: [],
				tasks: [],
				checkpoint: {},
				metadata: {},
				created_at: null,
			});
		if (path === `/threads/${threadId}/history`) return Response.json([]);
		return new Response("not found", { status: 404 });
	},
});
const home = mkdtempSync(join(tmpdir(), "gbench-runs-"));
const folder = join(home, "project");
mkdirSync(folder);
let nowIso = "2026-12-04T09:58:00Z";
const clock = () => new Date(nowIso);
const records = Records.open(folder, { home, clock });
// recording#D3: an outside run is kept only while the bench records
records.recordings.start();
nowIso = "2026-12-04T10:00:10Z";
afterAll(() => {
	fakeServer.stop(true);
	records.close();
});

test("a run whose thread is still busy after its stream ended reads running, never success (R14)", async () => {
	threadState.status = "busy";
	const ending = await runEndingOf(
		{ url, headers: {} },
		{
			graphId: "review_js",
			name: "r1",
			threadId,
			runId: "run-1",
			byBench: true,
		},
		undefined,
	);
	expect(ending.status).toBe("running");
});

test("a run created while the instance was down is recorded at the next start's first look (R17)", async () => {
	threadState.status = "idle";
	records.graphs.upsert({
		graphId: "review_js",
		url,
		language: "js",
		state: "up",
	});
	records.meta.set(`${OBSERVED_SINCE_KEY}${url}`, "2026-12-04T09:59:00Z");
	const restarted = new FolderRuns(records, {
		folder,
		clock,
		authHeader: undefined,
		records,
	});
	await restarted.observe(url);
	expect(
		records.runs.list({ graphId: "review_js", limit: 5 })[0],
	).toMatchObject({
		runId: "run-1",
		startedBy: "the developer's app",
		byBench: false,
		// the server's own times, whenever the bench saw it
		startedAt: "2026-12-04T10:00:01.000Z",
		endedAt: "2026-12-04T10:00:05.000Z",
	});
});

test("a look that finds nothing new on the server writes nothing: an idle bench moves no page", async () => {
	const restarted = new FolderRuns(records, {
		folder,
		clock,
		authHeader: undefined,
		records,
	});
	// the thread was last updated before what the previous look recorded: nothing to look at
	records.meta.set(`${OBSERVED_SINCE_KEY}${url}`, "2026-12-04T10:00:10Z");
	const before = records.changeMark();
	await restarted.observe(url);
	await restarted.observe(url);
	expect(records.changeMark()).toBe(before);
});
