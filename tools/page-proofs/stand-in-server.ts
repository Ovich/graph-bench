// The stand-in for a project's Agent Server and its models (dev tooling, never shipped):
// `bun stand-in-server.ts <port> <graph> [<ms a model call>]`. It answers the Agent Server's API for that one graph and
// writes the capture hook's own lines, a run of `CALLS` model calls: nothing is sent, nothing costs.
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const [port = "", graph = "", pace = "5"] = process.argv.slice(2);
const CALLS = 7;
const NODE = "work";
const MODEL = "claude-haiku-4-5";
/** What a field project's call holds, in characters. */
const SIZES = { prompt: 22_000, reply: 5_000, update: 8_000, state: 40_000 };

const captureFolder = process.env.GBENCH_CAPTURE_DIR;
if (captureFolder) mkdirSync(captureFolder, { recursive: true });
function capture(line: Record<string, unknown>) {
	if (!captureFolder) return;
	const day = new Date().toISOString().slice(0, 10);
	appendFileSync(
		join(captureFolder, `${process.pid}.${day}.jsonl`),
		`${JSON.stringify({ t: Date.now(), pid: process.pid, ...line })}\n`,
	);
}

function textOf(size: number): string {
	let text = "";
	while (text.length < size) text += `${Math.random().toString(36).slice(2)} `;
	return text.slice(0, size);
}
const base64Of = (value: unknown) =>
	Buffer.from(JSON.stringify(value)).toString("base64");

const stateOfThread = new Map<string, unknown>();
let callsSent = 0;

interface RunAsked {
	input?: unknown;
	metadata?: { gbench_replay?: string };
}

/** One model call: the hook's lines of what went out and of what came back. */
async function modelCall(of: Record<string, unknown>) {
	const id = `${process.pid}-${++callsSent}`;
	capture({
		type: "start",
		id,
		layer: "fetch",
		method: "POST",
		host: "api.anthropic.com",
		path: "/v1/messages",
		request_headers: {},
		retry: 0,
		assistant_id: graph,
		node: NODE,
		checkpoint_ns: `${NODE}:1`,
		task_id: "task",
		step: 1,
		...of,
	});
	capture({
		type: "request_body",
		id,
		b64: base64Of({
			model: MODEL,
			messages: [{ role: "user", content: textOf(SIZES.prompt) }],
		}),
	});
	await Bun.sleep(Number(pace) * (1 + Math.random() * 0.4));
	capture({
		type: "response",
		id,
		status: 200,
		response_headers: { "content-type": "application/json" },
	});
	capture({
		type: "chunk",
		id,
		b64: base64Of({
			model: MODEL,
			content: [{ type: "text", text: textOf(SIZES.reply) }],
			usage: { input_tokens: 5_000, output_tokens: 1_200 },
		}),
	});
	capture({ type: "done", id });
}

function streamedRun(thread: string, asked: RunAsked): Response {
	const run = randomUUID();
	const entry = randomUUID();
	stateOfThread.set(thread, { out: textOf(SIZES.state) });
	const encoder = new TextEncoder();
	const stream = new ReadableStream<Uint8Array>({
		async start(controller) {
			const event = (name: string, value: unknown) =>
				controller.enqueue(
					encoder.encode(`event: ${name}\ndata: ${JSON.stringify(value)}\n\n`),
				);
			event("metadata", { run_id: run });
			const ofRun = { root_run_id: entry, run_id: run, entry };
			capture({
				type: "invoke",
				...ofRun,
				thread,
				graph,
				input: asked.input,
				configurable: {},
				replay: asked.metadata?.gbench_replay,
				endSaid: true,
			});
			for (let call = 0; call < CALLS; call++) {
				await modelCall({ ...ofRun, thread_id: thread });
				event("updates", { [NODE]: { part: textOf(SIZES.update) } });
			}
			capture({ type: "root_ended", entry, root_run_id: entry });
			controller.close();
		},
	});
	return new Response(stream, {
		headers: {
			"content-type": "text/event-stream",
			"content-location": `/threads/${thread}/runs/${run}`,
		},
	});
}

const assistant = {
	assistant_id: graph,
	graph_id: graph,
	name: graph,
	metadata: {},
	config: {},
};
const drawing = {
	nodes: [{ id: "__start__" }, { id: NODE }, { id: "__end__" }],
	edges: [
		{ source: "__start__", target: NODE },
		{ source: NODE, target: "__end__" },
	],
};
const bodyOf = (request: Request) =>
	request.json().catch(() => ({})) as Promise<Record<string, unknown>>;

Bun.serve({
	port: Number(port),
	hostname: "127.0.0.1",
	idleTimeout: 120,
	routes: {
		"/ok": () => Response.json({ ok: true }),
		"/info": () =>
			Response.json({ version: "1.0.0", langgraph_js_version: "1.0.0" }),
		"/assistants/search": async (request) =>
			Response.json((await bodyOf(request)).offset ? [] : [assistant]),
		"/assistants/:id/graph": () => Response.json(drawing),
		"/assistants/:id/schemas": () =>
			Response.json({
				graph_id: graph,
				input_schema: null,
				state_schema: null,
			}),
		"/assistants/:id/subgraphs": () => Response.json({}),
		"/threads": async (request) =>
			Response.json({
				thread_id: (await bodyOf(request)).thread_id ?? randomUUID(),
				status: "idle",
			}),
		"/threads/:id/history": () => Response.json([]),
		"/threads/:id/state": {
			POST: () => Response.json({ checkpoint: {} }),
			GET: ({ params }) =>
				Response.json({
					values: stateOfThread.get(params.id) ?? {},
					next: [],
					tasks: [],
					checkpoint: { checkpoint_id: "last", checkpoint_ns: "" },
				}),
		},
		"/threads/:id/runs/stream": async (request) =>
			streamedRun(request.params.id, (await bodyOf(request)) as RunAsked),
	},
	fetch: () => new Response("not found", { status: 404 }),
});
console.log("ready");
