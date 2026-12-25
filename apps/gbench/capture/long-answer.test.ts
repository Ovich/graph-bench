// T54: the Node hook never changes what the app reads. A long streamed answer (a JSON text of ~15k characters, accented,
// sent in pieces of odd sizes that split characters, with pauses) read piece by piece as Anthropic's SDK reads it, 20
// times with the hook capturing: every answer the app read is byte for byte the one sent, and so is every one captured.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { freeLoopbackPort } from "../src/lib/free-port";
import { assembleCalls, capturedLines, runClient } from "./capture-harness.ts";

const CALLS = 20;

/** The answer: server-sent events carrying a JSON text of ~15k characters, as a model's long structured answer. */
const answer = (() => {
	const works = Array.from({ length: 60 }, (_, n) => ({
		titolo: `Opera n. ${n}: città, perché è così`,
		descrizione:
			"Un'analisi più ampia delle attività svolte, à è ì ò ù — “citazioni” incluse. ".repeat(
				3,
			),
	}));
	const text = JSON.stringify({ works });
	const events = [
		{
			type: "message_start",
			message: {
				id: "msg_long",
				usage: { input_tokens: 10, output_tokens: 1 },
			},
		},
		...Array.from({ length: Math.ceil(text.length / 40) }, (_, n) => ({
			type: "content_block_delta",
			index: 0,
			delta: { type: "text_delta", text: text.slice(n * 40, n * 40 + 40) },
		})),
		{
			type: "message_delta",
			delta: { stop_reason: "end_turn" },
			usage: { output_tokens: 3800 },
		},
		{ type: "message_stop" },
	];
	expect(text.length).toBeGreaterThan(15_000);
	return Buffer.from(
		events
			.map(
				(event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`,
			)
			.join(""),
	);
})();
const sentDigest = createHash("sha256").update(answer).digest("hex");

/** Odd piece sizes, most of them splitting a character or an event, a pause every few pieces. */
const PIECES = [1, 7, 333, 2, 1021, 5, 64, 4093, 3];

let server: ReturnType<typeof Bun.serve>;
beforeAll(() => {
	server = Bun.serve({
		port: freeLoopbackPort(),
		hostname: "127.0.0.1",
		fetch: () => {
			let at = 0;
			let n = 0;
			return new Response(
				new ReadableStream({
					async pull(controller) {
						if (at >= answer.length) return controller.close();
						const size = PIECES[n++ % PIECES.length] ?? 1;
						controller.enqueue(answer.subarray(at, at + size));
						at += size;
						if (n % 4 === 0) await Bun.sleep(1);
					},
				}),
				{ headers: { "content-type": "text/event-stream" } },
			);
		},
	});
});
afterAll(() => server.stop(true));

test("T54: a long streamed answer read 20 times through the Node hook reaches the app whole, and is captured whole", async () => {
	const run = await runClient(
		"node",
		`http://127.0.0.1:${server.port}`,
		"long-read",
		CALLS,
	);
	expect(run.output.error).toBeUndefined();
	expect(run.exitCode).toBe(0);
	expect(run.output.lengths).toEqual(Array(CALLS).fill(answer.length));
	expect(run.output.digests).toEqual(Array(CALLS).fill(sentDigest));
	const calls = assembleCalls(capturedLines(run.captureDir));
	expect(calls).toHaveLength(CALLS);
	for (const call of calls) expect(call.responseBody.equals(answer)).toBe(true);
}, 120_000);
