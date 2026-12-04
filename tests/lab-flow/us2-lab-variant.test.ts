// US2 (call-labs#D29): a sentence of the system file edited, the diff against the variant, a changed variant sent
// under a budget, its replies read with --varies, a try asked why, and a --dry --set that writes nothing.
import { afterAll, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
	coldTopicInput,
	FLOW_TEST_LIMIT_MS,
	labFolderOf,
	labSession,
	runAddressOf,
	servedExamples,
	skipReasonOf,
} from "./lab-session";

const session = labSession();
afterAll(async () => {
	await session.stop();
});

for (const example of servedExamples) {
	const graph = `research_${example.lang}`;
	const skipped = skipReasonOf(example);
	test.skipIf(skipped !== undefined)(
		skipped
			? `US2 ${graph}: skipped, ${skipped}`
			: `US2 ${graph}: an edited system file makes a variant`,
		async () => {
			expect((await session.gbench("attach", example.url ?? "")).code).toBe(0);
			const input = await session.inputFile(
				`us2-${example.lang}.json`,
				coldTopicInput(`lab us2 ${example.lang}`),
			);
			const run = runAddressOf(
				(await session.gbench("run", graph, "--input-file", input)).out,
			);
			const name = `edit${example.lang}`;
			const folder = labFolderOf(
				(await session.gbench("lab", `${run}/0004`, "--as", name)).out,
			);
			expect((await session.gbench("resend", name, "--n", "1")).code).toBe(0);

			const systemFile = join(folder, "system[0].system.md");
			const before = readFileSync(systemFile);
			writeFileSync(
				systemFile,
				before
					.toString("utf8")
					.replace("keep to what the topic asks", "keep to the topic"),
			);
			const diff = await session.gbench("show", `lab:${name}`, "--diff");
			expect(diff.out).toContain("system[0].system.md: text");
			expect(diff.out).toContain("+");

			const sent = await session.gbench(
				"resend",
				name,
				"--n",
				"3",
				"--why",
				"shorter rule",
				"--budget",
				"0.05",
			);
			expect(sent.code).toBe(0);
			expect(sent.out).toContain(`v:${name}-2  from ${name}`);

			const read = await session.gbench(
				"show",
				`v:${name}-2`,
				"--read",
				"response.content[0].text",
				"--varies",
			);
			expect(read.code).toBe(0);
			expect(read.out).toContain("no path varies between the tries");

			const asked = await session.gbench(
				"resend",
				`v:${name}-2/t:1`,
				"--ask",
				"why did you keep the second paragraph?",
			);
			expect(asked.code).toBe(0);
			expect(asked.out).toContain(`v:${name}-2/t:1/ask:1`);

			const params = readFileSync(join(folder, "params.json"));
			const dry = await session.gbench(
				"resend",
				name,
				"--set",
				"params.json:max_tokens=300",
				"--dry",
			);
			expect(dry.code).toBe(0);
			expect(dry.out).toContain("dry: nothing sent");
			expect(readFileSync(join(folder, "params.json")).equals(params)).toBe(
				true,
			);
		},
		FLOW_TEST_LIMIT_MS,
	);
}
