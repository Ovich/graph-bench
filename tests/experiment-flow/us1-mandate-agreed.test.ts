// US1 (experiments): a mandate proposed is printed "proposed, not agreed"; a changed send before the person's
// agreement exits 7, waiting on the person; once `--agreed` records their words, the send goes (D4, D12, D19).
import { afterAll, expect, test } from "bun:test";
import {
	changeSystemFile,
	coldTopicInput,
	endsExperimentAfterEach,
	FLOW_TEST_LIMIT_MS,
	labSession,
	mandateFileOf,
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
			? `US1 ${graph}: skipped, ${skipped}`
			: `US1 ${graph}: a send waits for the mandate's agreement`,
		async () => {
			expect((await session.gbench("attach", example.url ?? "")).code).toBe(0);
			const input = await session.inputFile(
				`exp-us1-${example.lang}.json`,
				coldTopicInput(`experiment us1 ${example.lang}`),
			);
			const name = `short${example.lang}`;
			const folder = await writeCallLab(session, graph, input, name);
			const mandate = await mandateFileOf(session, `us1-${example.lang}`, {
				budget: 0.05,
				involve: "every 2 rounds",
				peers: [{ name: "editor", looks_for: "a terse editor" }],
			});

			const proposed = await session.gbench(
				"experiment",
				`Can write give a shorter ${example.lang} report that keeps every fact?`,
				"--mandate",
				mandate,
			);
			expect(proposed.code).toBe(0);
			expect(proposed.out).toContain("proposed, not agreed");

			changeSystemFile(folder, "Write it shorter, every fact kept.");
			const early = await session.gbench("resend", name, "--n", "1");
			expect(early.code).toBe(7);
			expect(early.out).toContain("waiting on the person");
			expect(early.out).toContain("not agreed");

			const agreed = await session.gbench(
				"experiment",
				"--agreed",
				"yes, try shorter reports, up to five cents",
			);
			expect(agreed.code).toBe(0);
			const sent = await session.gbench("resend", name, "--n", "1");
			expect(sent.code).toBe(0);
			expect(sent.out).toContain(`v:${name}-2`);

			expect((await session.gbench("experiment", "--end")).code).toBe(0);
		},
		FLOW_TEST_LIMIT_MS,
	);
}
