// lab-tags#1256: tagged labs imported, one of them twice, resent as one batch on the stand-in, one row per lab: a
// never-sent lab as its recorded request, a re-imported one as its variant, a lab with an empty user turn not sent.
// `rates --tag` is lab-tags.test.ts's. Needs the stand-in only (GBENCH_STUB).
import { afterAll, expect, test } from "bun:test";
import {
	FLOW_TEST_LIMIT_MS,
	labSession,
	openAgreedExperiment,
} from "./lab-session";

const session = labSession();
afterAll(async () => {
	await session.stop();
});

const body = (text: string) => ({
	model: "claude-sonnet-5-5",
	max_tokens: 100,
	messages: [{ role: "user", content: text }],
});

test.skipIf(!process.env.GBENCH_STUB)(
	process.env.GBENCH_STUB
		? "resend --tag sends each tagged lab as one batch, the complete ones as one line"
		: "lab tags: skipped, GBENCH_STUB unset",
	async () => {
		for (const [name, text] of [
			["one", "case one"],
			["two", "case two"],
			["two", "case two, rebuilt"],
		] as const) {
			const file = await session.inputFile(`${name}.json`, body(text));
			const opened = await session.gbench(
				"lab",
				"--from-request",
				file,
				"--as",
				name,
				"--tag",
				"draft",
			);
			expect(opened.code, opened.out).toBe(0);
		}
		expect(
			(await session.gbench("lab", "--new", "empty", "--tag", "draft")).code,
		).toBe(0);
		// a re-imported variant is a changed send: the batch is a round of an agreed experiment
		await openAgreedExperiment(session, "Does the rebuilt prompt hold?", {
			budget: 5,
			involve: "at-end",
		});
		const sent = await session.gbench("resend", "--tag", "draft", "--n", "2");
		expect(sent.out).toContain("tag draft: 3 labs, 2 tries each, under exp:1");
		expect(sent.out).toMatch(/^complete: 2 labs$/m);
		const answers = await session.gbench("show", "v:two-2");
		expect(answers.out.match(/ answered /g)).toHaveLength(2);
		expect(sent.out).toContain(
			"empty  not sent: write messages[0].content[0].user.md first",
		);
		expect(sent.code, sent.out).toBe(1);
	},
	FLOW_TEST_LIMIT_MS,
);
