// The client's seam (D10): the body goes out with "stream":true right after its opening brace and nothing else
// changed; a streamed answer is assembled and its first content timed; a refusal comes back in the API's words.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { type AddressInfo, createServer } from "node:net";
import { AnthropicClient } from "./index";

const received: string[] = [];
const sse = (type: string, data: object) =>
	`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
let server: ReturnType<typeof Bun.serve>;
let busyLeft = 0;
/** What the bench passes at each send (experience-fixes#D25): the stand-in's URL and the placeholder, never a key. */
const toServer = () => ({
	apiKey: "stub-not-a-key",
	baseUrl: `http://127.0.0.1:${server.port}`,
});

beforeAll(() => {
	server = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		async fetch(request) {
			const body = await request.text();
			received.push(body);
			if (body.includes("busy") && busyLeft-- > 0)
				return Response.json(
					{
						type: "error",
						error: { type: "rate_limit_error", message: "too many" },
					},
					{ status: 429, headers: { "retry-after": "0" } },
				);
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
});

afterAll(() => {
	server.stop(true);
});

test("sends the body streamed, byte for byte past the insertion, and assembles the answer", async () => {
	let firstContentCalls = 0;
	const body =
		'{"model":"m","max_tokens":5,"messages":[{"role":"user","content":"é"}]}';
	const answer = await AnthropicClient.send(body, {
		...toServer(),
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
		{ ...toServer(), version: "2023-06-01" },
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
	const answer = await AnthropicClient.send("{}", {
		baseUrl: `http://127.0.0.1:${silent.port}`,
		version: "2023-06-01",
		idleLimitMs: 200,
	});
	silent.stop(true);
	expect(answer.status).toBe(0);
	expect(answer.error?.message).toContain("no answer from the API for 0.2 s");
});

test("a stream cut mid-way by a reset socket comes back as an answer's error, never a throw", async () => {
	const cut = createServer((socket) => {
		socket.on("error", () => {});
		socket.once("data", () => {
			const event = sse("message_start", {
				message: { id: "m", content: [], usage: { input_tokens: 9 } },
			});
			socket.write(
				`HTTP/1.1 200 OK

content-type: text/event-stream

transfer-encoding: chunked



${event.length.toString(16)}

${event}

`,
			);
			setTimeout(() => socket.destroy(), 50);
		});
	});
	await new Promise<void>((resolve) => cut.listen(0, "127.0.0.1", resolve));
	const { port } = cut.address() as AddressInfo;
	const answer = await AnthropicClient.send("{}", {
		baseUrl: `http://127.0.0.1:${port}`,
		version: "2023-06-01",
	});
	cut.close();
	expect(answer.error?.type).toBe("connection_error");
});

test("a rate-limited send goes again after its retry-after, at most 3 times", async () => {
	busyLeft = 2;
	const body = '{"model":"busy","max_tokens":5,"messages":[]}';
	const options = { ...toServer(), version: "2023-06-01" };
	const sentBefore = received.length;
	const answer = await AnthropicClient.send(body, options);
	expect(received.length - sentBefore).toBe(3);
	expect(answer.status).toBe(200);
	expect(answer.error).toBeUndefined();
	busyLeft = 9;
	const refused = await AnthropicClient.send(body, options);
	expect(refused.status).toBe(429);
	expect(refused.error?.type).toBe("rate_limit_error");
	expect(received.length - sentBefore).toBe(3 + 4);
});

test("T123: retries after a 429 are jittered, never all at once: each waits its retry-after and up to a quarter more (250 ms at least)", async () => {
	busyLeft = 6;
	const body = '{"model":"busy","max_tokens":5,"messages":[]}';
	const waits: { ms: number; why: string }[] = [];
	await Promise.all(
		[1, 2, 3].map(() =>
			AnthropicClient.send(body, {
				...toServer(),
				version: "2023-06-01",
				onLimited: (ms, why) => waits.push({ ms, why }),
			}),
		),
	);
	expect(waits.length).toBeGreaterThanOrEqual(3);
	for (const { ms, why } of waits) {
		expect(ms).toBeGreaterThanOrEqual(0);
		expect(ms).toBeLessThanOrEqual(250);
		expect(why).toBe("retry-after");
	}
	expect(new Set(waits.map(({ ms }) => ms)).size).toBeGreaterThan(1);
});
