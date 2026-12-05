// US3 (experiments): a keep waits for the person's yes (exit 7) and holds with `--agreed` (D16); a peer reads the
// round's brief blind to the other verdicts until it files its own (D18); `--end` sums the experiment up (D11).
import { afterAll, expect, test } from "bun:test";
import {
	changeSystemFile,
	coldTopicInput,
	endsExperimentAfterEach,
	FLOW_TEST_LIMIT_MS,
	labSession,
	openAgreedExperiment,
	servedExamples,
	skipReasonOf,
	writeCallLab,
} from "./experiment-session";

const session = labSession();
afterAll(async () => {
	await session.stop();
});
endsExperimentAfterEach(session);

for (const example of servedExamples) {
	const graph = `research_${example.lang}`;
	const skipped = skipReasonOf(example);
	test.skipIf(skipped !== undefined)(
		skipped
			? `US3 ${graph}: skipped, ${skipped}`
			: `US3 ${graph}: a keep holds with the person's yes; the peer files blind`,
		async () => {
			expect((await session.gbench("attach", example.url ?? "")).code).toBe(0);
			const input = await session.inputFile(
				`exp-us3-${example.lang}.json`,
				coldTopicInput(`experiment us3 ${example.lang}`),
			);
			const name = `keep${example.lang}`;
			const folder = await writeCallLab(session, graph, input, name);
			await openAgreedExperiment(
				session,
				`Can write give a terser ${example.lang} report?`,
				{
					budget: 0.05,
					peers: [{ name: "editor", looks_for: "a terse editor" }],
				},
			);
			changeSystemFile(folder, "Be terse; keep every fact.");
			expect((await session.gbench("resend", name, "--n", "1")).code).toBe(0);
			const variant = `v:${name}-2`;

			const waiting = await session.gbench(
				"verdict",
				variant,
				"keep",
				"keeps every fact, 30% shorter",
			);
			expect(waiting.code).toBe(7);
			const held = await session.gbench(
				"verdict",
				variant,
				"keep",
				"keeps every fact, 30% shorter",
				"--agreed",
				"yes, keep that one",
			);
			expect(held.code).toBe(0);

			const brief = await session.gbench(
				"show",
				variant,
				"--brief",
				"--by",
				"editor",
			);
			expect(brief.code).toBe(0);
			expect(brief.out).not.toContain("keeps every fact, 30% shorter");
			const blind = await session.gbench("show", "@exp", "--by", "editor");
			expect(blind.out).not.toContain("keeps every fact, 30% shorter");
			const filed = await session.gbench(
				"verdict",
				variant,
				"drop",
				"drops the date",
				"--by",
				"editor",
			);
			expect(filed.code).toBe(0);
			const seen = await session.gbench("show", "@exp", "--by", "editor");
			expect(seen.out).toContain("keeps every fact, 30% shorter");

			const ended = await session.gbench("experiment", "--end");
			expect(ended.code).toBe(0);
			expect(ended.out).toContain(variant);
			expect(ended.out).toContain("yes, keep that one");
		},
		FLOW_TEST_LIMIT_MS,
	);
}
