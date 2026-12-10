// US2 (call-labs#D29): a sentence of the system file edited, the diff against the variant, a changed variant sent
// under an agreed experiment (experiments#D12), its replies read with --varies, a try asked why, and a --dry --set
// that writes nothing.
import { afterAll, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
	coldTopicInput,
	FLOW_TEST_LIMIT_MS,
	labFolderOf,
	labSession,
	openAgreedExperiment,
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
			expect((await session.gbench("record", "on")).code).toBe(0);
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

			await openAgreedExperiment(
				session,
				`Does a shorter rule keep the ${example.lang} report?`,
				{ budget: 0.05, involve: "at-end" },
			);
			const sent = await session.gbench(
				"resend",
				name,
				"--n",
				"3",
				"--why",
				"shorter rule",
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

			// a lab opened from v:X: v:X is its baseline, so an unchanged resend refuses, and the first send is the change alone
			const fromVariant = `${name}fv`;
			const fvFolder = labFolderOf(
				(await session.gbench("lab", `v:${name}-2`, "--as", fromVariant)).out,
			);
			const unchanged = await session.gbench("resend", fromVariant, "--n", "1");
			expect(unchanged.code).toBe(2);
			expect(unchanged.out).toContain(`nothing changed from v:${name}-2`);
			const fvSystem = join(fvFolder, "system[0].system.md");
			writeFileSync(
				fvSystem,
				readFileSync(fvSystem, "utf8").replace(
					"keep to the topic",
					"keep strictly to the topic",
				),
			);
			const fvSent = await session.gbench(
				"resend",
				fromVariant,
				"--n",
				"1",
				"--why",
				"stricter rule",
			);
			expect(fvSent.code).toBe(0);
			expect(fvSent.out).toContain(`v:${fromVariant}  from ${name}-2`);
			expect(fvSent.out).toContain("why: stricter rule");
			expect(fvSent.out).not.toContain(`v:${fromVariant}-2`);
			expect((await session.gbench("experiment", "--end")).code).toBe(0);
		},
		FLOW_TEST_LIMIT_MS,
	);
}
