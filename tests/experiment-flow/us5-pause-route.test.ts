// US5 (experiments): the page's Pause, through its route and session (D23), stops the agent's next send, exit 7
// "paused by the person"; `wait '@exp'` exits 7 while paused and 0 once the page's Continue is pressed, and the
// send goes (D5, D17).
import { afterAll, expect, test } from "bun:test";
import {
	changeSystemFile,
	coldTopicInput,
	endsExperimentAfterEach,
	FLOW_TEST_LIMIT_MS,
	labSession,
	openAgreedExperiment,
	pageSessionOf,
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
			? `US5 ${graph}: skipped, ${skipped}`
			: `US5 ${graph}: the page's Pause holds the next send until Continue`,
		async () => {
			expect((await session.gbench("attach", example.url ?? "")).code).toBe(0);
			const input = await session.inputFile(
				`exp-us5-${example.lang}.json`,
				coldTopicInput(`experiment us5 ${example.lang}`),
			);
			const name = `pause${example.lang}`;
			const folder = await writeCallLab(session, graph, input, name);
			await openAgreedExperiment(
				session,
				`Does a plainer ${example.lang} report read better?`,
				{ budget: 0.05, involve: "at-end" },
			);
			const page = await pageSessionOf(session);

			expect((await page.press("pause")).ok).toBe(true);
			changeSystemFile(folder, "Write plainly.");
			const paused = await session.gbench("resend", name, "--n", "1");
			expect(paused.code).toBe(7);
			expect(paused.out).toContain("paused by the person");
			expect(paused.out).toContain("next: gbench wait '@exp'");
			const stillPaused = await session.gbench("wait", "@exp", "--for", "10");
			expect(stillPaused.code).toBe(7);

			expect((await page.press("continue")).ok).toBe(true);
			expect((await session.gbench("wait", "@exp")).code).toBe(0);
			expect((await session.gbench("resend", name, "--n", "1")).code).toBe(0);
			expect((await session.gbench("experiment", "--end")).code).toBe(0);
		},
		FLOW_TEST_LIMIT_MS,
	);
}
