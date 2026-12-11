// US1 (calls#D26): a run of agent_* makes two model calls and one tool, listed in run order, each call and block readable.
import { afterAll, expect, test } from "bun:test";
import {
	callRowsOf,
	FLOW_TEST_LIMIT_MS,
	gbenchSession,
	runAddressOf,
	servedExamples,
	skipReasonOf,
} from "./gbench-session";

const session = gbenchSession();
afterAll(async () => {
	await session.stop();
});

for (const example of servedExamples) {
	const graph = `agent_${example.lang}`;
	const skipped = skipReasonOf(example);
	test.skipIf(skipped !== undefined)(
		skipped
			? `US1 ${graph}: skipped, ${skipped}`
			: `US1 ${graph}: two calls and a tool, in run order`,
		async () => {
			expect((await session.gbench("attach", example.url ?? "")).code).toBe(0);
			const input = await session.inputFile(`${graph}.json`, {
				messages: [
					{ role: "user", content: "Count the words of: the quick brown fox" },
				],
			});
			const ran = await session.gbench("run", graph, "--input-file", input);
			expect(ran.code).toBe(0);
			expect(ran.out).toContain("calls: 2 model calls, 1 tool");
			const run = runAddressOf(ran.out);
			expect(run).toBeDefined();

			const shown = await session.gbench("show", `${run}`);
			expect(shown.code).toBe(0);
			expect(callRowsOf(shown.out).map((row) => row.number)).toEqual([
				"0001",
				"-",
				"0002",
			]);
			expect(callRowsOf(shown.out)[0]?.line).toContain("tool_use word_count");

			expect((await session.gbench("show", `${run}/0001`)).code).toBe(0);
			expect(
				(await session.gbench("show", `${run}/0002:messages[2].content[0]`))
					.code,
			).toBe(0);
		},
		FLOW_TEST_LIMIT_MS,
	);
}
