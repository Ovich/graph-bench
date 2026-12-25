// V4-4: a send billed but not answered is counted at its estimate, said "by estimate" in every view (resend, the variant,
// the try), so no view under-counts what the budget counts; a resend past its bound still names its round.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT } from "@graph-bench/contracts";
import { Records } from "../records";
import { labVerb, resendVerb } from ".";
import { labShownFor } from "./lab-show";

/** An API that starts its stream, then ends it on an error: billed, never answered. */
function failingMidStreamApi() {
	const events = [
		{ type: "message_start", message: { usage: { input_tokens: 1 } } },
		{
			type: "error",
			error: { type: "timeout_error", message: "no answer in time" },
		},
	];
	return Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: () =>
			new Response(
				events.map((each) => `data: ${JSON.stringify(each)}\n\n`).join(""),
			),
	});
}

/** An API that holds every send unanswered until it is stopped. */
function holdingApi() {
	return Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: () => new Promise<Response>(() => {}),
	});
}

async function labOn(api: { url: URL }, boundMs?: number) {
	const home = mkdtempSync(join(tmpdir(), "gbench-try-cost-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const clock = () => new Date();
	const records = Records.open(folder, { home, clock });
	const held: Promise<unknown>[] = [];
	const context = {
		folder,
		clock,
		authHeader: undefined,
		records,
		holdFor: (done: Promise<unknown>) => {
			held.push(done);
		},
		...(boundMs === undefined ? {} : { boundMs }),
	};
	await labVerb(context, {
		verb: "lab",
		args: [],
		flags: { "from-request": "r.json", as: "held" },
		folder,
		inputText: JSON.stringify({
			model: "claude-haiku-4-5",
			max_tokens: 9,
			messages: [{ role: "user", content: "held" }],
		}),
	});
	const resent = await resendVerb(context, {
		verb: "resend",
		args: ["held"],
		flags: { n: "1" },
		folder,
		send: { apiKey: "stub", baseUrl: api.url.href },
	});
	return { context, records, resent, held };
}

test("V4-4: a try billed but unanswered says its estimate the same way in resend, the variant and the try", async () => {
	const api = failingMidStreamApi();
	const { context, records, resent } = await labOn(api);
	expect(resent.exit).toBe(EXIT.failed);
	const variant = records.variants.ofLab("held").at(0)?.name ?? "";
	const [tried] = records.tries.ofVariant(variant);
	expect(tried?.estimated).toBe(true);
	const words = resent.text.match(/about [^,]+, by estimate/)?.[0];
	expect(words).toBeDefined();
	expect(labShownFor(context, `v:${variant}`, {}).text).toContain(
		`t:1  failed  `,
	);
	expect(labShownFor(context, `v:${variant}`, {}).text).toContain(
		words as string,
	);
	expect(labShownFor(context, `v:${variant}/t:1`, {}).text).toContain(
		words as string,
	);
	api.stop(true);
	records.close();
}, 15_000);

test("V4-4: a resend past its bound names the round it sent", async () => {
	const api = holdingApi();
	const { records, resent, held } = await labOn(api, 100);
	expect(resent.exit).toBe(EXIT.stillRunning);
	expect(resent.text).toContain("(original context)  round 1  1 sample");
	api.stop(true);
	await Promise.allSettled(held);
	records.close();
}, 15_000);
