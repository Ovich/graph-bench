// US2 (cost-cache#D22): a run's cost, per node costliest first, on its summary line and on a call's header.
import { afterAll, expect, test } from "bun:test";
import {
	coldTopicInput,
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

const moneyOf = (line: string) => Number(line.match(/\$(\d+(?:\.\d+)?)/)?.[1]);

for (const example of servedExamples) {
	const graph = `research_${example.lang}`;
	const skipped = skipReasonOf(example);
	test.skipIf(skipped !== undefined)(
		skipped
			? `US2 ${graph}: skipped, ${skipped}`
			: `US2 ${graph}: the run's cost, per node costliest first, and each call's`,
		async () => {
			expect((await session.gbench("attach", example.url ?? "")).code).toBe(0);
			const input = await session.inputFile(
				`us2-${example.lang}.json`,
				coldTopicInput(`us2 ${example.lang}`),
			);
			const ran = await session.gbench("run", graph, "--input-file", input);
			expect(ran.out).toMatch(/calls: .*\| cost \$/);
			const run = runAddressOf(ran.out);

			const cost = await session.gbench("show", `${run}`, "--cost");
			expect(cost.code).toBe(0);
			const [headline, ...rest] = cost.out.split(/\r?\n/);
			expect(headline).toMatch(
				/^cost \$\S+ \| 4 calls \| in \S+ \| out \S+ \| \d+% of input read from the cache/,
			);
			const nodeCosts = rest
				.filter((line) => /^\s*\S+\s+\d+\s+\$/.test(line))
				.map(moneyOf);
			expect(nodeCosts.length).toBeGreaterThan(0);
			expect(nodeCosts).toEqual([...nodeCosts].sort((a, b) => b - a));

			const call = await session.gbench("show", `${run}/0004`);
			expect(call.out).toMatch(/cache read \d+/);
			expect(call.out).toMatch(/cache written \d+/);
			expect(call.out).toMatch(/cost \$/);
		},
		FLOW_TEST_LIMIT_MS,
	);
}
