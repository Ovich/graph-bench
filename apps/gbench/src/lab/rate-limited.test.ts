// T123: a resend that meets the API's rate limit says each wait once, as it starts, and times each try as `show` does:
// from its first send to its end, the waits included.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { labVerb, resendVerb } from ".";
import { roomOf } from "./send-room";

/** An API whose first two sends are refused with a 429 (retry-after 1 s); it answers every other. */
function limitingApi() {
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
	return Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: () =>
			++asked <= 2
				? Response.json(
						{
							type: "error",
							error: { type: "rate_limit_error", message: "slow down" },
						},
						{ status: 429, headers: { "retry-after": "1" } },
					)
				: new Response(
						events.map((each) => `data: ${JSON.stringify(each)}\n\n`).join(""),
					),
	});
}

test("T123: each wait on a 429 said once, its retry-after named; each try timed from its first send, as show times it", async () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-limited-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const clock = () => new Date();
	const records = Records.open(folder, { home, clock });
	const api = limitingApi();
	const said: string[] = [];
	const context = {
		folder,
		clock,
		authHeader: undefined,
		records,
		say: (line: string) => said.push(line),
	};
	await labVerb(context, {
		verb: "lab",
		args: [],
		flags: { "from-request": "r.json", as: "pace" },
		folder,
		inputText: JSON.stringify({
			model: "claude-haiku-5-5",
			max_tokens: 9,
			messages: [{ role: "user", content: "pace" }],
		}),
	});
	const variantNow = () => records.now.lab("pace")?.inFlight;
	expect(variantNow()).toBeUndefined();
	const sending = resendVerb(context, {
		verb: "resend",
		args: ["pace"],
		flags: { n: "2" },
		folder,
		send: { apiKey: "stub", baseUrl: api.url.href },
	});
	while (!said.length) await Bun.sleep(5);
	// as the room holds them, for the page's thread: both tries, until each ended
	const [[named = "", open] = []] = Object.entries(variantNow() ?? {});
	expect(open).toBe(2);
	expect(open).toBe(roomOf(records).inFlight(named));
	const answer = await sending;
	expect(variantNow()).toBeUndefined();
	const waits = said.filter((line) => line.startsWith("rate-limited:"));
	// the first try limited twice: two waits, each said once, as it begins
	expect(waits).toHaveLength(2);
	for (const each of waits)
		expect(each).toMatch(/^rate-limited: waiting 1\.[0-3] s \(retry-after\)$/);
	const variant = records.tries.ofVariant("pace").at(0)?.variant ?? "pace";
	const took = records.tries
		.ofVariant(variant)
		.map(({ sentMs, endedMs }) =>
			(((endedMs ?? 0) - (sentMs ?? 0)) / 1000).toFixed(1),
		);
	// the limited try's own time holds its waits
	expect(Math.max(...took.map(Number))).toBeGreaterThanOrEqual(2);
	for (const each of took) expect(answer.text).toContain(`  ${each} s  `);
	api.stop(true);
	records.close();
}, 15_000);
