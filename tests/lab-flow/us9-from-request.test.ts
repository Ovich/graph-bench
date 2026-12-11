// from-request#1255: a Messages body captured elsewhere opens as a lab and its baseline resends on the stand-in,
// whatever the body's own `stream` said (the bench sets it). Needs the stand-in only (GBENCH_STUB), no example graph.
import { afterAll, expect, test } from "bun:test";
import { FLOW_TEST_LIMIT_MS, labSession } from "./lab-session";

const session = labSession();
afterAll(async () => {
	await session.stop();
});

const body = {
	model: "claude-sonnet-4-5",
	max_tokens: 200,
	system: [{ type: "text", text: "Answer in one short sentence." }],
	messages: [{ role: "user", content: "imported request flow" }],
};

test.skipIf(!process.env.GBENCH_STUB)(
	process.env.GBENCH_STUB
		? "an imported request resends: stream true, false or absent"
		: "an imported request: skipped, GBENCH_STUB unset",
	async () => {
		for (const [name, stream] of [
			["imptrue", true],
			["impfalse", false],
			["impnone", undefined],
		] as const) {
			const file = await session.inputFile(
				`${name}.json`,
				stream === undefined ? body : { ...body, stream },
			);
			const opened = await session.gbench(
				"lab",
				"--from-request",
				file,
				"--as",
				name,
			);
			expect(opened.code, opened.out).toBe(0);
			expect(opened.out).toContain(`from imported request ${name}.json`);
			const sent = await session.gbench("resend", name, "--n", "1");
			expect(sent.code, sent.out).toBe(0);
		}
	},
	FLOW_TEST_LIMIT_MS,
);
