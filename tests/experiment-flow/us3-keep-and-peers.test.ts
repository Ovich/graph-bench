// US3 (experiments): a keep waits for the human's yes (exit 7) and holds with `--agreed` (D16); a peer reads the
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
			: `US3 ${graph}: a keep holds with the human's yes; the peer files blind`,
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
					good: [
						{ name: "facts", asks: "Is every fact of the topic there?" },
						{ name: "terse", asks: "Is every word needed?" },
					],
				},
			);
			changeSystemFile(folder, "Be terse; keep every fact.");
			expect((await session.gbench("resend", name, "--n", "2")).code).toBe(0);
			const variant = `v:${name}-2`;

			// no one but its author has judged it: the answer is the command that gets a judge
			const unjudged = await session.gbench("decide", variant, "keep", "good");
			expect(unjudged.code).toBe(2);
			expect(unjudged.out).toContain("next: gbench compare v1");
			// the stand-in for the API says the same to both: the reader's texts differ
			const replies = await session.inputFile(
				`as-shown-${example.lang}.jsonl`,
				{},
			);
			const line = (reply: string, text: string) =>
				JSON.stringify({ reply, text });
			await Bun.write(
				replies,
				[1, 2]
					.flatMap((n) => [
						line(`${variant}/t:${n}`, "Four facts."),
						line(`v:${name}/t:${n}`, "Four facts, and more."),
					])
					.join("\n"),
			);
			const asked = await session.gbench(
				"compare",
				variant,
				"--replies",
				replies,
			);
			expect(asked.code).toBe(0);
			const files = [...asked.out.matchAll(/Read (.*judge-\d\.txt), whole/g)];
			expect(files).toHaveLength(2);
			expect((await session.gbench("compare", variant)).code).toBe(3);
			// stand-ins for the judges: each reads its file and writes its pick where it says
			const grades = (grade: number) => ({ facts: grade, terse: grade });
			for (const [, file = ""] of files) {
				const told = await Bun.file(file).text();
				await Bun.write(
					/and nothing else, to\n(.*)\n/.exec(told)?.[1] ?? "",
					JSON.stringify({
						pair: /^p-\w+$/m.exec(told)?.[0],
						grades_1: grades(8),
						grades_2: grades(6),
						better: "1",
						why: "1 says it in fewer words",
					}),
				);
			}
			const compared = await session.gbench("compare", variant);
			expect(compared.code).toBe(0);
			expect(compared.out).toContain(": inconclusive");
			const n = /compare:(\d+)/.exec(compared.out)?.[1];
			expect((await session.gbench("show", `compare:${n}/1`)).out).toContain(
				"1 says it in fewer words",
			);

			const waiting = await session.gbench(
				"verdict",
				variant,
				"keep",
				"keeps every fact, 30% shorter",
			);
			expect(waiting.code).toBe(7);
			expect(waiting.out).toContain(`rests on compare:${n}`);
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
