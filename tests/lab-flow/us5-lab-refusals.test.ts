// US5 (call-labs#D29): a failed call's lab has no baseline and is refused until its files change; on a research
// write call's lab with no spending cap set, past the original context's 3 free samples, a fourth and a changed
// variant are refused (exit 2, next: the cap, node-replay#D8, #D17), and sprint 5's --budget is refused (§6).
import { afterAll, expect, test } from "bun:test";
import {
	changeSystemFile,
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
			expect(opened.out).toContain("no original context");
			const early = await session.gbench("resend", failedLab);
			expect(early.code).toBe(2);
			expect(early.out).toContain(
				"this call failed: change its files or name blocks with --without, then resend",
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
			expect(fourth.out).toContain("no spending cap set");
			expect(fourth.out).toContain(
				"gbench budget <dollars> --ok '<their words>'",
			);

			changeSystemFile(folder, "Keep to the topic.");
			const changed = await session.gbench("resend", name, "--n", "1");
			expect(changed.code).toBe(2);
			expect(changed.out).toContain("no spending cap set");

			const budgeted = await session.gbench(
				"resend",
				name,
				"--n",
				"1",
				"--budget",
				"0.05",
			);
			expect(budgeted.code).toBe(2);
			expect(budgeted.out).toContain("the lab budget is gone");
		},
		FLOW_TEST_LIMIT_MS,
	);
}
