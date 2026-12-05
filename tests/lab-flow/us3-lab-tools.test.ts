// US3 (call-labs#D29): an agent call's lab sent without its tools differs; filled with the tools the stand-in
// captured from the call (D28), the fill, sent under an agreed experiment (experiments#D12), is checked again and
// matches; Copy ↑ and --find from the CLI.
import { afterAll, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
	capturedToolsOf,
	FLOW_TEST_LIMIT_MS,
	labFolderOf,
	labSession,
	openAgreedExperiment,
	runAddressOf,
	servedExamples,
	skipReasonOf,
} from "./lab-session";

const session = labSession();
const captureFolder = process.env.GBENCH_STUB_CAPTURE;
afterAll(async () => {
	await session.stop();
});

for (const example of servedExamples) {
	const graph = `agent_${example.lang}`;
	const skipped =
		skipReasonOf(example) ??
		(captureFolder ? undefined : "GBENCH_STUB_CAPTURE unset");
	test.skipIf(skipped !== undefined)(
		skipped
			? `US3 ${graph}: skipped, ${skipped}`
			: `US3 ${graph}: the missing tools differ, filled they match`,
		async () => {
			expect((await session.gbench("attach", example.url ?? "")).code).toBe(0);
			const input = await session.inputFile(`us3-${example.lang}.json`, {
				messages: [
					{
						role: "user",
						content: `count the quick brown fox ${crypto.randomUUID()}`,
					},
				],
			});
			const run = runAddressOf(
				(await session.gbench("run", graph, "--input-file", input)).out,
			);
			const tools = capturedToolsOf(captureFolder ?? "");
			const name = `tools${example.lang}`;
			const folder = labFolderOf(
				(await session.gbench("lab", `${run}/0001`, "--as", name)).out,
			);

			const bare = await session.gbench("resend", name);
			expect(bare.out).toMatch(
				/differs by [1-9]\d* tokens: something is missing/,
			);

			writeFileSync(join(folder, "tools.json"), JSON.stringify(tools));
			await openAgreedExperiment(
				session,
				`Do the captured tools make the ${example.lang} call match?`,
				{ budget: 0.05, involve: "at-end" },
			);
			const filled = await session.gbench("resend", name);
			expect(filled.code).toBe(0);
			expect(filled.out).toContain(`v:${name}-2`);
			expect(filled.out).toContain("match: matches");

			const copy = await session.gbench(
				"show",
				`${run}/0002:messages[2].content[0]`,
				"--up-to",
				"--check",
			);
			expect(copy.out).toContain("not sendable: tools not in the stream");
			expect(copy.out).toContain('"anthropic-version"');
			expect(copy.out).not.toContain("stub-not-a-key");

			const found = await session.gbench(
				"show",
				`${run}/0001:messages[0].content[0]`,
				"--find",
				"quick brown",
			);
			expect(found.code).toBe(0);
			expect(found.out).toContain('--patch: [{"at":"messages[0].content[0]"');
			expect((await session.gbench("experiment", "--end")).code).toBe(0);
		},
		FLOW_TEST_LIMIT_MS,
	);
}
