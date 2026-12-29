// A stand-in for a version's Agent Server in versions' and replay's tests: listens on the port it is given, answers `/ok`
// (or, with `never-ready`, 503 for ever; with `crash`, ends at once, saying why). With `warming` it is an Agent Server
// whose graph `agent_js` (nodes plan, write) is read slower than a read's bound for its first 3 s, as a JS server
// compiling a graph on its first read (SH-MJ1). With `answers` it is one whose graph `shop` (nodes plan, write, send) replies
// in the name its run's config gives, and replies nothing to a run without one; an input's `fail` makes its run throw that,
// and a thread's history is its last run's one final state (T83). With `schemas-fail` its schemas answer 500, as LangGraph's
// JS server does where a graph's code can't be read; with `schemas-time-out <n>`, n times for want of time, then whole.
import { appendFileSync, existsSync } from "node:fs";

const [port, mode, slowMs] = process.argv.slice(2);
if (mode === "crash") {
	appendFileSync("starts.txt", "crash\n");
	console.error("fake server: cannot load graph agent_js");
	process.exit(1);
}
// one that ends before it answers, naming no cause
if (mode === "silent-end") {
	console.log("fake server: starting");
	process.exit(1);
}
// one whose first start, or each, ends as langgraph_api's does on Windows, reading its core's address as it is written
if (mode === "address-race" || mode === "address-race-once") {
	const isFirst = !existsSync("starts.txt");
	appendFileSync("starts.txt", "address\n");
	if (isFirst || mode === "address-race") {
		console.error(
			"Traceback (most recent call last):\n  File \"embedded_core.py\", line 118, in _wait_for_address\nPermissionError: [Errno 13] Permission denied: 'C:\\\\Temp\\\\langgraph-core-nvkqpz5q\\\\address'",
		);
		process.exit(1);
	}
}
// one whose graph lacks a package says so and goes on running, never answering; one that only notes it goes on starting
if (mode === "module-missing") {
	console.error(
		"Error: Cannot find package 'zod' imported from graph.ts\n  code: 'ERR_MODULE_NOT_FOUND'",
	);
	await Bun.sleep(600_000);
}
if (mode === "module-noted") {
	console.error("tracing is off: No module named 'ddtrace'");
	for (let second = 0; second < 6; second++) {
		await Bun.sleep(1_000);
		console.error("fake server: starting");
	}
}
// the store hook's environment as the bench started it (store-capture §5), in its capture folder for the tests to read
if (process.env.GBENCH_CAPTURE_DIR)
	await Bun.write(
		`${process.env.GBENCH_CAPTURE_DIR}/started-with.json`,
		JSON.stringify({
			NODE_OPTIONS: process.env.NODE_OPTIONS,
			GBENCH_STORE_SEEDS: process.env.GBENCH_STORE_SEEDS,
		}),
	);
// one that listens only after a while, as a real server does, each start noted
if (mode === "slow-start") {
	appendFileSync("starts.txt", "slow\n");
	await Bun.sleep(1_500);
}
const startedAt = performance.now();
const WARMING_MS = 3_000;

/** Each thread's last run: its id and its final values, what its history gives (T83). */
const lastRunOf = new Map<string, { runId: string; values: unknown }>();

/** The graph that answers by its config: any thread stands before `write`. */
const answering = async (path: string, request: Request) => {
	if (path === "/info") return Response.json({ langgraph_js_version: "0.0.0" });
	if (path === "/assistants/search")
		return Response.json([{ graph_id: "shop", assistant_id: "a1" }]);
	if (path === "/assistants/a1/graph")
		return Response.json({
			nodes: ["__start__", "plan", "write", "send"].map((id) => ({ id })),
			edges: [],
		});
	if (path === "/assistants/a1/schemas")
		return Response.json({ state_schema: { properties: { topic: {} } } });
	if (path === "/threads") {
		const { thread_id } = (await request.json().catch(() => ({}))) as {
			thread_id?: string;
		};
		return Response.json({ thread_id: thread_id ?? crypto.randomUUID() });
	}
	if (path.endsWith("/state"))
		return Response.json({ values: {}, next: ["write"], tasks: [] });
	const threadId = path.split("/")[2] ?? "";
	if (path.endsWith("/history")) {
		const last = lastRunOf.get(threadId);
		return Response.json(
			last
				? [
						{
							values: last.values,
							next: [],
							tasks: [],
							checkpoint: {
								thread_id: threadId,
								checkpoint_ns: "",
								checkpoint_id: `${last.runId}-end`,
							},
							metadata: { run_id: last.runId, step: 3, source: "loop" },
							created_at: new Date().toISOString(),
						},
					]
				: [],
		);
	}
	if (!path.endsWith("/runs/stream")) return undefined;
	const { config, input } = (await request.json()) as {
		config?: { configurable?: { shop?: string } };
		input?: { slowMs?: number; fail?: string };
	};
	const reply = `it comes Monday, says ${config?.configurable?.shop ?? "nobody"}`;
	const runId = crypto.randomUUID();
	const values = { ...input, reply, sent: reply };
	if (!input?.fail) lastRunOf.set(threadId, { runId, values });
	// as a dev server logs a run that threw (V1-51)
	else console.error(`Error: ${input.fail}\n    at graph (src/graph.ts:1:1)`);
	const events = [
		["metadata", { run_id: runId }],
		...(input?.fail
			? [["error", { error: "GraphValueError", message: input.fail }]]
			: [
					["updates", { write: { reply } }],
					["updates", { send: { sent: reply } }],
				]),
	].map(
		([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
	);
	// an input's `slowMs`: the run's first event at once, its last that much later (T71: a run read in the background)
	const slowMs = input?.slowMs ?? 0;
	return new Response(
		new ReadableStream({
			async start(controller) {
				controller.enqueue(new TextEncoder().encode(events[0]));
				await Bun.sleep(slowMs);
				controller.enqueue(new TextEncoder().encode(events.slice(1).join("")));
				controller.close();
			},
		}),
		{ headers: { "content-type": "text/event-stream" } },
	);
};

const route = async (request: Request): Promise<Response> => {
	const path = new URL(request.url).pathname;
	if (mode === "answers") {
		const answer = path === "/ok" ? undefined : await answering(path, request);
		if (answer) return answer;
	}
	if (mode === "never-ready") return new Response("starting", { status: 503 });
	if (mode === "slow-schemas") return slowSchemas(path);
	if (mode?.startsWith("schemas-") && path.endsWith("/schemas")) {
		const failed = failedSchemas();
		if (failed) return failed;
	}
	if (mode?.startsWith("schemas-")) return slowSchemas(path, 0);
	if (mode === "busy-ok") return busyOk(path);
	if (mode === "held") return held(path);
	if (mode !== "warming" || path === "/ok") return Response.json({ ok: true });
	if (path === "/info") return Response.json({ langgraph_js_version: "0.0.0" });
	if (path === "/assistants/search")
		return Response.json([{ graph_id: "agent_js", assistant_id: "a1" }]);
	if (performance.now() - startedAt < WARMING_MS) await Bun.sleep(2_000);
	if (path === "/assistants/a1/graph")
		return Response.json({
			nodes: [{ id: "__start__" }, { id: "plan" }, { id: "write" }],
			edges: [],
		});
	if (path === "/assistants/a1/schemas")
		return Response.json({ state_schema: { properties: { topic: {} } } });
	return new Response("no such route", { status: 404 });
};
/** C3-3: a TS server whose graph's schemas take `slowMs` on every read (a TypeScript compile in a worker), its `/ok` at once. */
const slowSchemas = async (
	path: string,
	takesMs = Number(slowMs ?? 9_000),
): Promise<Response> => {
	if (path === "/ok") return Response.json({ ok: true });
	if (path === "/info") return Response.json({ langgraph_js_version: "0.0.0" });
	if (path === "/assistants/search")
		return Response.json([{ graph_id: "agent_js", assistant_id: "a1" }]);
	if (path === "/assistants/a1/graph")
		return Response.json({
			nodes: [{ id: "__start__" }, { id: "plan" }, { id: "write" }],
			edges: [],
		});
	if (path === "/assistants/a1/schemas") {
		console.error("Cannot find module '../blocks/examples/classic-icons.typ'");
		await Bun.sleep(takesMs);
		return Response.json({ state_schema: { properties: { topic: {} } } });
	}
	return new Response("no such route", { status: 404 });
};
/** A schemas read answered 500, its error and the cause under it in the log, as Node writes them. */
let schemasFailed = 0;
const failedSchemas = (): Response | undefined => {
	if (mode === "schemas-time-out" && schemasFailed >= Number(slowMs))
		return undefined;
	schemasFailed++;
	const cause =
		mode === "schemas-time-out"
			? "Schema extract worker timed out"
			: 'Failed to find export "graph"';
	console.error(
		`Error: Failed to extract schema for "agent_js"\n    at getCachedStaticGraphSchema (load.mjs:93:19) {\n  [cause]: Error: ${cause}\n      at Worker (index.mjs:23:24)\n}`,
	);
	console.log("info:    ▪ --> GET /assistants/a1/schemas 500 1s");
	return new Response("Internal Server Error", { status: 500 });
};
/** C3-3: a server busy once it is up (a TypeScript compile beside it): its first `/ok` at once, every later one past a
 * probe's bound. */
let okAnswered = false;
const busyOk = async (path: string): Promise<Response> => {
	if (path === "/ok" && okAnswered) await Bun.sleep(3_000);
	if (path === "/ok") okAnswered = true;
	return Response.json({ ok: true });
};
/** C3-3: a server whose loop is held by runs it was left with (an earlier line's): every answer past a read's own 1.5 s
 * bound, under a ready probe's 2 s. */
const HELD_MS = 1_800;
const held = async (path: string): Promise<Response> => {
	await Bun.sleep(HELD_MS);
	return path === "/ok" ? Response.json({ ok: true }) : slowSchemas(path);
};
// on ::1 as `langgraph dev` serves at localhost, never every interface (FIX11)
Bun.serve({ port: Number(port), hostname: "::1", fetch: route });
console.log(`fake server on ${port}${mode ? ` (${mode})` : ""}`);
console.error("fake server: a line on stderr");
