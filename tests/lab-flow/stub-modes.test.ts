// The stand-in's verifier modes (T136b), started as its own process (AGENTS.md rule 3): "[rate-limit]" is a 429 with its
// retry-after every time; "[rate-limit-once]" one 429 for a body, then its answer; "[slow]" holds its answer.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { resolve } from "node:path";
import { killTree } from "../../tools/dev-field/supervisor";

const stubScript = resolve(
	import.meta.dir,
	"../../examples/anthropic-stub/anthropic-stub.mjs",
);
const READY_LIMIT_MS = 10_000;
const SLOW_MS = 1_500;
let stub: ReturnType<typeof Bun.spawn>;
let base = "";

beforeAll(async () => {
	const probe = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch: () => new Response(),
	});
	const port = probe.port ?? 0;
	probe.stop(true);
	stub = Bun.spawn(["node", stubScript, String(port)], {
		windowsHide: true,
		env: {
			...process.env,
			STUB_FIRST_MS: "0",
			STUB_TOKEN_MS: "0",
			STUB_RETRY_AFTER_S: "2",
			STUB_SLOW_MS: String(SLOW_MS),
		},
		stdout: "pipe",
		stderr: "pipe",
	});
	const reader = (stub.stdout as ReadableStream<Uint8Array>).getReader();
	const deadline = Date.now() + READY_LIMIT_MS;
	let seen = "";
	while (!seen.includes("listening")) {
		if (Date.now() > deadline)
			throw new Error(`the stand-in not ready after ${READY_LIMIT_MS} ms`);
		const { value, done } = await reader.read();
		if (done) throw new Error("the stand-in exited before its ready line");
		seen += new TextDecoder().decode(value);
	}
	base = `http://127.0.0.1:${port}`;
});
// `node` can be a launcher that starts the real one as its child (nvm's on Windows): the tree is ended
afterAll(() => {
	if (stub) killTree(stub.pid);
});

const send = (text: string) =>
	fetch(`${base}/v1/messages`, {
		method: "POST",
		headers: {
			"content-type": "application/json",
			"x-api-key": "stub-not-a-key",
		},
		body: JSON.stringify({
			model: "claude-stand-in",
			max_tokens: 16,
			messages: [{ role: "user", content: text }],
		}),
	});

test("[rate-limit] is a 429 rate_limit_error with its retry-after, every time", async () => {
	for (const _ of [1, 2]) {
		const limited = await send("count this [rate-limit]");
		expect(limited.status).toBe(429);
		expect(limited.headers.get("retry-after")).toBe("2");
		expect(
			((await limited.json()) as { error: { type: string } }).error.type,
		).toBe("rate_limit_error");
	}
});

test("[rate-limit-once] is one 429 for a body, then its answer; another body is limited once too", async () => {
	expect((await send("once [rate-limit-once]")).status).toBe(429);
	expect((await send("once [rate-limit-once]")).status).toBe(200);
	expect((await send("another [rate-limit-once]")).status).toBe(429);
});

test("[slow] holds its answer the stand-in's slow time; a plain call does not wait", async () => {
	const plainAt = performance.now();
	expect((await send("quick")).status).toBe(200);
	expect(performance.now() - plainAt).toBeLessThan(SLOW_MS);
	const slowAt = performance.now();
	expect((await send("take your time [slow]")).status).toBe(200);
	expect(performance.now() - slowAt).toBeGreaterThanOrEqual(SLOW_MS - 50);
});
