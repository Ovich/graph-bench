// key-per-send#1251: the instance holds no key (started without the variables, by a first `record`); a `resend` carries
// the calling shell's key to the stand-in, else the one in the project's `.env` in the bench's home; with neither it is
// refused in the bench's words, nothing sent.
import { afterAll, expect, test } from "bun:test";
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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
		: "key per send: the shell's key goes with the send, else the project's own file's; neither, no send",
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
			"no GBENCH_ANTHROPIC_API_KEY, in this shell or in the project's .env in the bench's home",
		);
		expect(keyless.out).toContain(
			"hint: the person writes GBENCH_ANTHROPIC_API_KEY=<their key> in that file themselves",
		);

		const sent = await session.gbench("resend", name, "--n", "1");
		expect(sent.code, sent.out).toBe(0);

		const brief = await session.bare("--json");
		expect(
			(JSON.parse(brief.out) as { data: { brief: { labSends: string } } }).data
				.brief.labSends,
		).toBe("not set");

		// the person's file: read at the next send, by an instance already running, from a shell with no key
		const projects = join(session.benchHome, "projects");
		const [project = ""] = readdirSync(projects);
		writeFileSync(
			join(projects, project, ".env"),
			`GBENCH_ANTHROPIC_API_KEY=stub-not-a-key\nGBENCH_ANTHROPIC_BASE_URL=${process.env.GBENCH_STUB}\n`,
		);
		const fromFile = await session.bare("resend", name, "--n", "1");
		expect(fromFile.code, fromFile.out).toBe(0);
	},
	FLOW_TEST_LIMIT_MS,
);
