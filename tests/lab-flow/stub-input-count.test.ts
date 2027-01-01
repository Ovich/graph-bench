// The stand-in's input count, held (call-labs#D28): a call and its lab's send count alike when their bodies hold the
// same blocks, and differ by exactly the tools' tokens when the lab lacks them. The stand-in is started as its own
// process (AGENTS.md rule 3: the workspace never imports it).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { killTree } from "../../tools/dev-field/supervisor";

const stubScript = resolve(
	import.meta.dir,
	"../../examples/anthropic-stub/anthropic-stub.mjs",
);
const READY_LIMIT_MS = 10_000;
const capture = mkdtempSync(join(tmpdir(), "gb-stub-count-"));
let stub: ReturnType<typeof Bun.spawn>;
let base = "";

async function freePort(): Promise<number> {
	const probe = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch: () => new Response(),
	});
	const port = probe.port ?? 0;
	probe.stop(true);
	return port;
}

beforeAll(async () => {
	const port = await freePort();
	stub = Bun.spawn(["node", stubScript, String(port), capture], {
		windowsHide: true,
		env: { ...process.env, STUB_FIRST_MS: "0", STUB_TOKEN_MS: "0" },
		stdout: "pipe",
		stderr: "pipe",
	});
	const reader = (stub.stdout as ReadableStream<Uint8Array>).getReader();
	const ready = (async () => {
		let seen = "";
		while (!seen.includes("listening")) {
			const { value, done } = await reader.read();
			if (done) throw new Error("the stand-in exited before its ready line");
			seen += new TextDecoder().decode(value);
		}
	})();
	const limit = new Promise((_, refuse) =>
		setTimeout(
			() =>
				refuse(new Error(`the stand-in not ready after ${READY_LIMIT_MS} ms`)),
			READY_LIMIT_MS,
		),
	);
	await Promise.race([ready, limit]);
	base = `http://127.0.0.1:${port}`;
});

// `node` can be a launcher that starts the real one as its child (nvm's on Windows): the tree is ended
afterAll(() => {
	if (stub) killTree(stub.pid);
});

const tool = {
	name: "word_count",
	description: "Count the words of a text.",
	input_schema: { type: "object", properties: { text: { type: "string" } } },
};
const system = [
	{
		type: "text",
		text: "You count words.",
		cache_control: { type: "ephemeral" },
	},
];

const CAPTURE_LIMIT_MS = 5_000;

/** The capture's lines once it holds `count` (the stand-in appends a request's line after its answer ends). */
async function capturedLines(count: number): Promise<{ tools: unknown }[]> {
	const end = Date.now() + CAPTURE_LIMIT_MS;
	for (;;) {
		const lines = readFileSync(join(capture, "calls.jsonl"), "utf8")
			.trim()
			.split(/\r?\n/)
			.map((line) => JSON.parse(line));
		if (lines.length >= count) return lines;
		if (Date.now() > end)
			throw new Error(
				`the capture holds ${lines.length} lines after ${CAPTURE_LIMIT_MS} ms, not ${count}`,
			);
		await Bun.sleep(50);
	}
}

async function inputOf(request: object): Promise<number> {
	const answer = await fetch(`${base}/v1/messages`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({
			model: "claude-haiku-5-5",
			max_tokens: 16,
			...request,
		}),
		signal: AbortSignal.timeout(10_000),
	});
	const usage = (await answer.json()).usage;
	return (
		usage.input_tokens +
		usage.cache_creation_input_tokens +
		usage.cache_read_input_tokens
	);
}

test("a string content and its one text block, marked or not, count alike", async () => {
	const asString = await inputOf({
		system,
		messages: [{ role: "user", content: "count the quick brown fox" }],
	});
	const asBlock = await inputOf({
		system: [{ type: "text", text: "You count words." }],
		messages: [
			{
				role: "user",
				content: [
					{
						type: "text",
						text: "count the quick brown fox",
						cache_control: { type: "ephemeral" },
					},
				],
			},
		],
	});
	expect(asBlock).toBe(asString);
});

test("a send without the call's tools counts less by the tools' tokens, and the capture keeps the tools as sent", async () => {
	const messages = [{ role: "user", content: "count the lazy dog" }];
	const withTools = await inputOf({ tools: [tool], system, messages });
	const without = await inputOf({ system, messages });
	expect(withTools - without).toBe(Math.ceil(JSON.stringify(tool).length / 4));
	const lines = await capturedLines(4);
	expect(lines.at(-2).tools).toEqual([tool]);
	expect(lines.at(-1).tools).toBeNull();
});

test("an empty text block in system or in a message is refused in the API's words (D38)", async () => {
	const refusalOf = async (request: object) => {
		const answer = await fetch(`${base}/v1/messages`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				model: "claude-haiku-5-5",
				max_tokens: 16,
				...request,
			}),
			signal: AbortSignal.timeout(10_000),
		});
		return { status: answer.status, error: (await answer.json()).error };
	};
	const empty = { type: "text", text: "" };
	expect(
		await refusalOf({
			system: [empty],
			messages: [{ role: "user", content: "hi" }],
		}),
	).toEqual({
		status: 400,
		error: {
			type: "invalid_request_error",
			message: "system: text content blocks must be non-empty",
		},
	});
	expect(
		await refusalOf({ messages: [{ role: "user", content: [empty] }] }),
	).toEqual({
		status: 400,
		error: {
			type: "invalid_request_error",
			message: "messages: text content blocks must be non-empty",
		},
	});
});
