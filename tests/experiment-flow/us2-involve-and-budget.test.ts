// US2 (experiments): under `every 2 rounds`, the third round exits 7 until the person's answer is recorded (D15);
// a second experiment on the same question, its budget below the first's spend, is refused exit 2 with the
// question's spend across both (D14).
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
			? `US2 ${graph}: skipped, ${skipped}`
			: `US2 ${graph}: every 2 rounds stops, an answer lifts it; the question's budget holds across experiments`,
		async () => {
			expect((await session.gbench("attach", example.url ?? "")).code).toBe(0);
			const input = await session.inputFile(
				`exp-us2-${example.lang}.json`,
				coldTopicInput(`experiment us2 ${example.lang}`),
			);
			const name = `rounds${example.lang}`;
			const folder = await writeCallLab(session, graph, input, name);
			expect((await session.gbench("resend", name, "--n", "1")).code).toBe(0);
			const question = `Can write keep every ${example.lang} fact in fewer words?`;
			await openAgreedExperiment(session, question, {
				budget: 0.05,
				involve: "every 2 rounds",
			});

			for (const round of [1, 2]) {
				changeSystemFile(folder, `Round ${round}: fewer words.`);
				const sent = await session.gbench("resend", name, "--n", "1");
				expect(sent.code).toBe(0);
			}
			changeSystemFile(folder, "Round 3: fewer words.");
			const stopped = await session.gbench("resend", name, "--n", "1");
			expect(stopped.code).toBe(7);
			expect(stopped.out).toContain("waiting on the person: every 2 rounds");
			expect(stopped.out).toContain("next: gbench wait '@exp'");

			const answered = await session.gbench(
				"experiment",
				"--asked",
				"Two rounds in, shall I go on?",
				"--answer",
				"go on",
			);
			expect(answered.code).toBe(0);
			expect((await session.gbench("resend", name, "--n", "1")).code).toBe(0);
			const ended = await session.gbench("experiment", "--end");
			expect(ended.code).toBe(0);

			await openAgreedExperiment(session, question, { budget: 0.000001 });
			changeSystemFile(folder, "Round 4: fewer words.");
			const refused = await session.gbench("resend", name, "--n", "1");
			expect(refused.code).toBe(2);
			expect(refused.out).toMatch(/spent \$\S+/);
			expect((await session.gbench("experiment", "--end")).code).toBe(0);
		},
		FLOW_TEST_LIMIT_MS,
	);
}
