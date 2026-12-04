// US5 (call-labs#D29): a failed call's lab has no baseline and is refused until its files change; on a research
// write call's lab, past the baseline's 3 free tries, a fourth try and a changed variant with no budget are refused
// (exit 2, the --budget line), and a budget below what was spent is refused with what was spent (D19, D35).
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
	const skipped = skipReasonOf(example);
	test.skipIf(skipped !== undefined)(
		skipped
			? `US5 ${example.lang}: skipped, ${skipped}`
			: `US5 ${example.lang}: a failed call's lab and the budget's refusals`,
		async () => {
			expect((await session.gbench("attach", example.url ?? "")).code).toBe(0);
			const refused = await session.inputFile(
				`us5-${example.lang}-refused.json`,
				{
					messages: [{ role: "user", content: "refuse this call" }],
				},
			);
			const failedRun = runAddressOf(
				(
					await session.gbench(
						"run",
						`agent_${example.lang}`,
						"--input-file",
						refused,
					)
				).out,
			);
			const failedLab = `failed${example.lang}`;
			const opened = await session.gbench(
				"lab",
				`${failedRun}/0001`,
				"--as",
				failedLab,
			);
			expect(opened.out).toContain("no baseline");
			const early = await session.gbench("resend", failedLab);
			expect(early.code).toBe(2);
			expect(early.out).toContain(
				"this call failed: change its files, then resend",
			);

			const input = await session.inputFile(
				`us5-${example.lang}.json`,
				coldTopicInput(`lab us5 ${example.lang}`),
			);
			const run = runAddressOf(
				(
					await session.gbench(
						"run",
						`research_${example.lang}`,
						"--input-file",
						input,
					)
				).out,
			);
			const name = `cap${example.lang}`;
			const folder = labFolderOf(
				(await session.gbench("lab", `${run}/0004`, "--as", name)).out,
			);
			expect((await session.gbench("resend", name, "--n", "3")).code).toBe(0);

			const fourth = await session.gbench("resend", name, "--n", "1");
			expect(fourth.code).toBe(2);
			expect(fourth.out).toContain(`next: gbench resend ${name} --budget 0.15`);

			const systemFile = join(folder, "system[0].system.md");
			writeFileSync(
				systemFile,
				readFileSync(systemFile, "utf8").replace(
					"keep to what the topic asks",
					"keep to the topic",
				),
			);
			const changed = await session.gbench("resend", name, "--n", "1");
			expect(changed.code).toBe(2);
			expect(changed.out).toContain("needs the lab's budget");

			const tooSmall = await session.gbench(
				"resend",
				name,
				"--n",
				"1",
				"--budget",
				"0.00001",
			);
			expect(tooSmall.code).toBe(2);
			expect(tooSmall.out).toMatch(
				/budget reached; spent \$\S+ of \$0\.0000100/,
			);
		},
		FLOW_TEST_LIMIT_MS,
	);
}
