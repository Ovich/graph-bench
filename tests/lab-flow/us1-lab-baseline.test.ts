// US1 (call-labs#D29): a research run's write call opened as a lab and resent: its files listed with the missing
// parts, three tries in the send order, the match check, the lab shown with its variant.
import { afterAll, expect, test } from "bun:test";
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
			? `US1 ${graph}: skipped, ${skipped}`
			: `US1 ${graph}: the write call's lab, resent, matches`,
		async () => {
			expect((await session.gbench("attach", example.url ?? "")).code).toBe(0);
			const input = await session.inputFile(
				`us1-${example.lang}.json`,
				coldTopicInput(`lab us1 ${example.lang}`),
			);
			const run = runAddressOf(
				(await session.gbench("run", graph, "--input-file", input)).out,
			);
			const name = `warm${example.lang}`;

			const opened = await session.gbench("lab", `${run}/0004`, "--as", name);
			expect(opened.code).toBe(0);
			expect(labFolderOf(opened.out)).toContain(`labs`);
			expect(opened.out).toMatch(/system\[0\]\.system\.md\s+\S+/);
			expect(opened.out).toMatch(/tools\.json\s+missing: not in the stream/);
			expect(opened.out).toContain(`next: gbench resend ${name}`);

			const sent = await session.gbench("resend", name, "--n", "3");
			expect(sent.code).toBe(0);
			expect(sent.out).toMatch(new RegExp(`v:${name}/t:3\\s+answered`));
			expect(sent.out).toContain("match: matches");

			const shown = await session.gbench("show", `lab:${name}`);
			expect(shown.code).toBe(0);
			expect(shown.out).toContain(`v:${name}`);
		},
		FLOW_TEST_LIMIT_MS,
	);
}
