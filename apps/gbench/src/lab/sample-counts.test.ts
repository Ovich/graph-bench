// SH3-9: a count of samples is singular at one, in `show lab:<name>` and the batch's lines (`resend --tag`).
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { labVerb, resendVerb } from ".";
import { labShownFor } from "./lab-show";

function bench() {
	const home = mkdtempSync(join(tmpdir(), "gbench-sample-counts-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const clock = () => new Date("2026-12-11T10:00:00Z");
	const records = Records.open(folder, { home, clock });
	return { folder, clock, authHeader: undefined, records };
}

const body = JSON.stringify({
	model: "claude-sonnet-5-5",
	max_tokens: 400,
	messages: [{ role: "user", content: [{ type: "text", text: "hi" }] }],
});

test("SH3-9: one sample is said `1 sample`, in show lab: and in resend --tag --n 1 --dry", async () => {
	const context = bench();
	await labVerb(
		context as never,
		{
			args: [],
			flags: { "from-request": "dev.json", as: "dev-lab", tag: "dev" },
			inputText: body,
		} as never,
	);
	context.records.variants.add({
		name: "dev-lab-2",
		lab: "dev-lab",
		snapshot: "s",
		changes: [],
	});
	context.records.tries.add({
		variant: "dev-lab-2",
		round: 1,
		n: 1,
		kind: "try",
		status: "answered",
		cost: 0.00001,
		sentMs: 1,
		response: { content: [{ type: "text", text: "hello" }] },
	} as never);
	const shown = labShownFor(context as never, "lab:dev-lab", {}).text;
	expect(shown).toContain("  1 sample  ");
	expect(shown).not.toContain("1 samples");
	const dry = await resendVerb(
		context as never,
		{
			args: [],
			flags: { tag: "dev", n: "1", dry: true },
			send: { apiKey: "stub-not-a-key", baseUrl: "http://127.0.0.1:9" },
		} as never,
	);
	expect(dry.text).not.toMatch(/\b1 samples\b/);
});

test("V5-m14: show v:<variant> --read --varies counts one answered sample in the singular", async () => {
	const context = bench();
	await labVerb(
		context as never,
		{
			args: [],
			flags: { "from-request": "dev.json", as: "dev-lab", tag: "dev" },
			inputText: body,
		} as never,
	);
	context.records.variants.add({
		name: "dev-lab-2",
		lab: "dev-lab",
		snapshot: "s",
		changes: [],
	});
	context.records.tries.add({
		variant: "dev-lab-2",
		round: 1,
		n: 1,
		kind: "try",
		status: "answered",
		cost: 0.00001,
		sentMs: 1,
		response: { content: [{ type: "text", text: "hello" }] },
	} as never);
	const shown = labShownFor(context as never, "v:dev-lab-2", {
		read: "response.content[0].text",
		varies: true,
	}).text;
	expect(shown).toContain("1 answered sample");
	expect(shown).not.toContain("1 answered samples");
});
