// A model-call client for the Node hook's tests: node --import capture.mjs node-client.mjs <url> <mode> <count>
// mode: sequential | parallel | long-read (read piece by piece as Anthropic's SDK reads a stream, T54) | tagged | labelled (a class-named run, its label in metadata and tags) | node-http | dir-removed | next-day (a call, the clock a day on, a call: T59b) | no-graph | invokes (two in-process invokes, no server). Every mode but no-graph calls inside a LangGraph
// run's context, as a graph's node does; no-graph calls outside any. Prints one JSON line: the response bytes' lengths and
// digests, or the failing call.
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { rmSync } from "node:fs";
import http from "node:http";

const [baseUrl, mode, countArg] = process.argv.slice(2);
const count = Number(countArg ?? 1);
const FAKE_KEY = process.env.FAKE_KEY;
const CALL_WATCHDOG_MS = 10_000;

const requestBodyOf = (n) =>
	JSON.stringify({
		model: "claude-haiku-5-5",
		max_tokens: 64,
		stream: n % 2 === 0,
		messages: [{ role: "user", content: `call ${n}` }],
	});

async function oneCall(n) {
	const response = await fetch(`${baseUrl}/v1/messages?key=${FAKE_KEY}`, {
		method: "POST",
		headers: {
			"content-type": "application/json",
			"x-api-key": FAKE_KEY,
			authorization: `Bearer ${FAKE_KEY}`,
			"x-stainless-retry-count": "0",
		},
		body: requestBodyOf(n),
		signal: AbortSignal.timeout(CALL_WATCHDOG_MS),
	});
	if (mode !== "long-read") return Buffer.from(await response.arrayBuffer());
	const pieces = [];
	for await (const piece of response.body) pieces.push(piece);
	return Buffer.concat(pieces);
}

async function guarded(n) {
	try {
		return await oneCall(n);
	} catch (error) {
		console.log(JSON.stringify({ failedCall: n, error: String(error) }));
		process.exit(1);
	}
}

const storage = new AsyncLocalStorage();
globalThis[Symbol.for("ls:tracing_async_local_storage")] = storage;
const config = {
	configurable: {
		thread_id: "thread-1",
		checkpoint_ns: "agent:task-1",
		__pregel_task_id: "task-1",
	},
	metadata: {
		run_id: "run-1",
		langgraph_node: "agent",
		langgraph_step: 3,
		assistant_id: "assistant-1",
	},
};

// FIX10 NEW-13: a call named by its model's class, its label in its metadata and tags only
if (mode === "labelled") {
	config.runName = "CachedChatAnthropic";
	config.tags = ["seq:step:1", "offer.settle"];
	config.metadata.label = "offer.settle";
}

/** Runs `work` the way a graph's node does: inside its run's config (no-graph: outside any). */
const inGraph = (work) =>
	mode === "no-graph"
		? work()
		: storage.run({ extra: { [Symbol.for("lc:child_config")]: config } }, work);

const received = [];
// an app's in-process invokes (app-project#1261): no run_id; one abort signal shared by an invoke's tasks, as @langchain/langgraph 1.4.21 and 1.7.7 have
if (mode === "invokes")
	await Promise.all(
		["g1", undefined].map(async (graph_id) => {
			const signals = { externalAbortSignal: new AbortController().signal };
			for (const node of ["a", "b"]) {
				const nodeConfig = {
					configurable: { __pregel_abort_signals: signals },
					metadata: { langgraph_node: node, graph_id },
				};
				await storage.run(
					{ extra: { [Symbol.for("lc:child_config")]: nodeConfig } },
					async () => received.push(await guarded(0)),
				);
			}
		}),
	);
else
	await inGraph(async () => {
		if (mode === "parallel")
			received.push(
				...(await Promise.all(
					Array.from({ length: count }, (_, n) => guarded(n)),
				)),
			);
		else if (mode === "tagged" || mode === "labelled")
			received.push(await guarded(0));
		else if (mode === "node-http") {
			await new Promise((done) => {
				const url = new URL(`${baseUrl}/v1/messages`);
				const request = http.request(
					url,
					{ method: "POST", headers: { "content-type": "application/json" } },
					(response) => {
						response.resume();
						response.on("end", done);
					},
				);
				request.end(requestBodyOf(1));
			});
		} else if (mode === "dir-removed") {
			received.push(await guarded(0)); // the first call starts the file
			rmSync(process.env.GBENCH_CAPTURE_DIR, { recursive: true, force: true });
			received.push(await guarded(1));
		} else if (mode === "next-day") {
			received.push(await guarded(0));
			const now = Date.now;
			Date.now = () => now() + 86_400_000;
			received.push(await guarded(1));
		} else for (let n = 0; n < count; n++) received.push(await guarded(n));
	});

console.log(
	JSON.stringify({
		lengths: received.map((bytes) => bytes.length),
		digests: received.map((bytes) =>
			createHash("sha256").update(bytes).digest("hex"),
		),
		firstBody: received[0]?.toString("base64"),
	}),
);
