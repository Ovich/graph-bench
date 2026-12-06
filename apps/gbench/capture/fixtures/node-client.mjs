// A model-call client for the Node hook's tests: node --import capture.mjs node-client.mjs <url> <mode> <count>
// mode: sequential | parallel | tagged | node-http | dir-removed. Prints one JSON line: the response bytes' lengths, or the failing call.
import { AsyncLocalStorage } from "node:async_hooks";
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
	return Buffer.from(await response.arrayBuffer());
}

async function guarded(n) {
	try {
		return await oneCall(n);
	} catch (error) {
		console.log(JSON.stringify({ failedCall: n, error: String(error) }));
		process.exit(1);
	}
}

const received = [];
if (mode === "parallel")
	received.push(
		...(await Promise.all(Array.from({ length: count }, (_, n) => guarded(n)))),
	);
else if (mode === "tagged") {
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
	received.push(
		await storage.run(
			{ extra: { [Symbol.for("lc:child_config")]: config } },
			() => guarded(0),
		),
	);
} else if (mode === "node-http") {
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
	rmSync(process.env.GBENCH_CAPTURE_DIR, { recursive: true, force: true });
	received.push(await guarded(0));
} else for (let n = 0; n < count; n++) received.push(await guarded(n));

console.log(
	JSON.stringify({
		lengths: received.map((bytes) => bytes.length),
		firstBody: received[0]?.toString("base64"),
	}),
);
