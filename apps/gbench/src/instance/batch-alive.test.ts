// The instance outlives a verb's answer while its sends go on: a batch's queue, a single send, an ask (lifetime), and
// the tries an ended one left are told as cut.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { labVerb, resendVerb } from "../lab";
import { Records } from "../records";
import { Lifetime } from "./lifetime";

const TOLD = "cut: the bench stopped before its answer";

/** An API that answers each request after `afterMs`, a short text. */
function slowApi(afterMs: number) {
	let asked = 0;
	const events = [
		{ type: "message_start", message: { usage: { input_tokens: 1 } } },
		{ type: "content_block_start", index: 0, content_block: { type: "text" } },
		{
			type: "content_block_delta",
			index: 0,
			delta: { type: "text_delta", text: "ok" },
		},
		{ type: "message_delta", delta: {}, usage: { output_tokens: 1 } },
		{ type: "message_stop" },
	];
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: async () => {
			asked++;
			await Bun.sleep(afterMs);
			return new Response(
				events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""),
			);
		},
	});
	return { server, asked: () => asked };
}

async function bench(afterMs: number, labs: string[]) {
	const home = mkdtempSync(join(tmpdir(), "gbench-batch-alive-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const clock = () => new Date();
	const records = Records.open(folder, { home, clock });
	const api = slowApi(afterMs);
	let idleAt: number | undefined;
	const context = {
		folder,
		clock,
		authHeader: undefined,
		records,
		holdFor: (work: Promise<unknown>) => lifetime.holdFor(work),
	};
	const lifetime = Lifetime.start(
		context,
		{ onIdle: () => (idleAt = performance.now()) },
		{ serversSilentMs: 10, nothingAttachedMs: 10 },
	);
	for (const as of labs)
		await labVerb(context, {
			verb: "lab",
			args: [],
			flags: { "from-request": "r.json", as, tag: "t" },
			folder,
			inputText: JSON.stringify({
				model: "claude-haiku-5-5",
				max_tokens: 9,
				messages: [{ role: "user", content: as }],
			}),
		});
	const resend = (args: string[], flags: Record<string, string>) =>
		resendVerb(context, {
			verb: "resend",
			args,
			flags,
			folder,
			send: { apiKey: "stub", baseUrl: api.server.url.href },
		});
	return {
		resend,
		asked: api.asked,
		idleAt: () => idleAt,
		statuses: () =>
			labs.flatMap((lab) =>
				records.tries.ofVariant(lab).map((each) => each.status),
			),
		end: () => {
			lifetime.stop();
			api.server.stop(true);
			records.close();
		},
	};
}

// no page, no verb counted in progress: the verb is taken to have answered long ago, its sends going on
test("a batch's queued labs and a send in flight keep the instance; it ends once the last is recorded", async () => {
	// one lab more than the room takes: the last waits for the others, then is sent
	const labs = Array.from({ length: 19 }, (_, at) => `l${at}x`);
	const held = await bench(1_500, labs);
	const done = held.resend([], { tag: "t", n: "1" });
	await Bun.sleep(2_200);
	expect(held.asked()).toBe(19);
	// the idle check ran twice, the last lab in flight
	expect(held.idleAt()).toBeUndefined();
	await done;
	expect(held.statuses()).toEqual(labs.map(() => "answered"));
	await Bun.sleep(1_200);
	expect(held.idleAt()).toBeDefined();
	held.end();
}, 15_000);

test("a single resend and an ask keep it too", async () => {
	const held = await bench(1_500, ["a"]);
	const single = held.resend(["a"], { n: "1" });
	await Bun.sleep(1_200);
	expect(held.idleAt()).toBeUndefined();
	await single;
	const ask = held.resend(["v:a/t:1"], { ask: "why?" });
	await Bun.sleep(1_200);
	expect(held.idleAt()).toBeUndefined();
	await ask;
	expect(held.asked()).toBe(2);
	held.end();
}, 15_000);

test("a try an ended instance left sending is failed, with its reason; the others are left as they are", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-cut-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock: () => new Date() });
	for (const [n, status] of [
		[1, "answered"],
		[2, "sending"],
		[3, "failed"],
	] as const)
		records.tries.add({
			variant: "v",
			round: 1,
			n,
			kind: "try",
			status,
			...(status === "failed" ? { error: "400 bad" } : {}),
		});
	records.tries.cutSending();
	expect(
		records.tries.ofVariant("v").map((each) => [each.status, each.error]),
	).toEqual([
		["answered", undefined],
		["failed", TOLD],
		["failed", "400 bad"],
	]);
	records.close();
});
