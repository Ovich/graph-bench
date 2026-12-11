// key-per-send#1251: the instance holds no key (started without the variables, by `record on`); a `resend` carries
// the calling shell's key to the stand-in, and a shell with no key is refused in its own words, nothing sent.
import { afterAll, expect, test } from "bun:test";
import {
	coldTopicInput,
	FLOW_TEST_LIMIT_MS,
	labSession,
	runAddressOf,
	servedExamples,
	skipReasonOf,
} from "./lab-session";

const session = labSession();
afterAll(async () => {
	await session.stop();
});

const example = servedExamples[0];
const skipped = example ? skipReasonOf(example) : "no example served";
test.skipIf(skipped !== undefined)(
	skipped
		? `key per send: skipped, ${skipped}`
		: "key per send: the shell's key goes with the send; no key in the shell, no send",
	async () => {
		if (!example) return;
		const graph = `research_${example.lang}`;
		expect((await session.gbench("attach", example.url ?? "")).code).toBe(0);
		const input = await session.inputFile(
			`key-${example.lang}.json`,
			coldTopicInput(`key per send ${example.lang}`),
		);
		const run = runAddressOf(
			(await session.gbench("run", graph, "--input-file", input)).out,
		);
		const name = `key${example.lang}`;
		expect(
			(await session.gbench("lab", `${run}/0004`, "--as", name)).code,
		).toBe(0);

		const keyless = await session.bare("resend", name, "--n", "1");
		expect(keyless.code, keyless.out).toBe(2);
		expect(keyless.out).toContain(
			"no GBENCH_ANTHROPIC_API_KEY in this shell (the one running gbench resend)",
		);
		expect(keyless.out).toContain(
			"hint: set GBENCH_ANTHROPIC_API_KEY in this shell, then run the same command",
		);

		const sent = await session.gbench("resend", name, "--n", "1");
		expect(sent.code, sent.out).toBe(0);

		const brief = await session.bare("--json");
		expect(
			(JSON.parse(brief.out) as { data: { brief: { labSends: string } } }).data
				.brief.labSends,
		).toBe("not set");
	},
	FLOW_TEST_LIMIT_MS,
);
