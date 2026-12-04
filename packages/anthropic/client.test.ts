// The client's seam (D10): the body goes out with "stream":true right after its opening brace and nothing else
// changed; a streamed answer is assembled and its first content timed; a refusal comes back in the API's words.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { AnthropicClient } from "./index";

const received: string[] = [];
const sse = (type: string, data: object) =>
	`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
let server: ReturnType<typeof Bun.serve>;
const saved = { ...process.env };

beforeAll(() => {
	server = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		async fetch(request) {
			const body = await request.text();
			received.push(body);
			if (body.includes("refuse"))
				return Response.json(
					{
						type: "error",
						error: { type: "invalid_request_error", message: "refused here" },
					},
					{ status: 400 },
				);
			return new Response(
				[
					sse("message_start", {
						message: {
							id: "m",
							role: "assistant",
							content: [],
							usage: { input_tokens: 9 },
						},
					}),
					sse("content_block_start", {
						index: 0,
						content_block: { type: "text", text: "" },
					}),
					sse("content_block_delta", {
						index: 0,
						delta: { type: "text_delta", text: "Hi" },
					}),
					sse("content_block_delta", {
						index: 0,
						delta: { type: "text_delta", text: " there" },
					}),
					sse("content_block_stop", { index: 0 }),
					sse("message_delta", {
						delta: { stop_reason: "end_turn" },
						usage: { output_tokens: 2 },
					}),
					sse("message_stop", {}),
				].join(""),
				{ headers: { "content-type": "text/event-stream" } },
			);
		},
	});
	process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${server.port}`;
	process.env.ANTHROPIC_API_KEY = "stub-not-a-key";
});

afterAll(() => {
	server.stop(true);
	process.env = saved;
});

test("sends the body streamed, byte for byte past the insertion, and assembles the answer", async () => {
	let firstContentCalls = 0;
	const body =
		'{"model":"m","max_tokens":5,"messages":[{"role":"user","content":"é"}]}';
	const answer = await AnthropicClient.send(body, {
		version: "2023-06-01",
		onFirstContent: () => firstContentCalls++,
	});
	expect(received.at(-1)).toBe(`{"stream":true,${body.slice(1)}`);
	expect(answer.status).toBe(200);
	expect(answer.message).toMatchObject({
		content: [{ type: "text", text: "Hi there" }],
		stop_reason: "end_turn",
	});
	expect(answer.usage).toEqual({ input_tokens: 9, output_tokens: 2 });
	expect(firstContentCalls).toBe(1);
	expect(answer.timing.firstContent).not.toBeNull();
});

test("a refusal comes back with the API's words", async () => {
	const answer = await AnthropicClient.send(
		'{"model":"m","messages":[{"role":"user","content":"refuse"}]}',
		{ version: "2023-06-01" },
	);
	expect(answer.status).toBe(400);
	expect(answer.error).toEqual({
		type: "invalid_request_error",
		message: "refused here",
	});
});

test("a send whose server accepts and never answers ends after the idle limit, in words naming the wait", async () => {
	const silent = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch: () => new Promise<Response>(() => {}),
	});
	process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${silent.port}`;
	const answer = await AnthropicClient.send("{}", {
		version: "2023-06-01",
		idleLimitMs: 200,
	});
	silent.stop(true);
	expect(answer.status).toBe(0);
	expect(answer.error?.message).toContain("no answer from the API for 0.2 s");
});
