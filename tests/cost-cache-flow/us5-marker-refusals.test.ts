// US5 (cost-cache#D22): agent_* sends five markers, or a 1 h marker after a 5 min one; the provider refuses the call
// and --cache names the rule it broke.
import { afterAll, expect, test } from "bun:test";
import {
	FLOW_TEST_LIMIT_MS,
	gbenchSession,
	runAddressOf,
	servedExamples,
	skipReasonOf,
} from "./cost-cache-session";

const session = gbenchSession();
afterAll(async () => {
	await session.stop();
});

const refusals = [
	{
		message: "five markers",
		apiWords:
			"A maximum of 4 blocks with cache_control may be provided. Found 5.",
		rule: "more than four markers",
	},
	{
		message: "mixed ttl",
		apiWords:
			"a ttl='1h' cache_control block must not come after a ttl='5m' cache_control block",
		rule: "a 1 h marker after a 5 min one",
	},
];

for (const example of servedExamples) {
	const graph = `agent_${example.lang}`;
	const skipped = skipReasonOf(example);
	for (const refusal of refusals) {
		test.skipIf(skipped !== undefined)(
			skipped
				? `US5 ${graph} ${refusal.message}: skipped, ${skipped}`
				: `US5 ${graph} ${refusal.message}: refused, the rule named`,
			async () => {
				expect((await session.gbench("attach", example.url ?? "")).code).toBe(
					0,
				);
				const input = await session.inputFile(
					`us5-${example.lang}-${refusal.message.replace(" ", "-")}.json`,
					{
						messages: [
							{
								role: "user",
								content: `Count the words of: ${refusal.message}`,
							},
						],
					},
				);
				const ran = await session.gbench("run", graph, "--input-file", input);
				// the Python Agent Server hides a provider's words behind "An internal error occurred"
				if (example.lang === "js") expect(ran.out).toContain(refusal.apiWords);
				const run = runAddressOf(ran.out);
				const cache = await session.gbench("show", `${run}`, "--cache");
				expect(cache.out).toContain(refusal.rule);
			},
			FLOW_TEST_LIMIT_MS,
		);
	}
}
