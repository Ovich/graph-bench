// US5 (calls#D26): a call the model refuses fails the run, exit 1, and call 0001 is listed failed.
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
			? `US5 ${graph}: skipped, ${skipped}`
			: `US5 ${graph}: a refused call fails the run`,
		async () => {
			expect((await session.gbench("attach", example.url ?? "")).code).toBe(0);
			const input = await session.inputFile(`${graph}-refused.json`, {
				messages: [{ role: "user", content: "Please refuse this call." }],
			});
			const ran = await session.gbench("run", graph, "--input-file", input);
			expect(ran.code).toBe(1);
			const run = runAddressOf(ran.out);

			const shown = await session.gbench("show", `${run}`);
			const firstCall = callRowsOf(shown.out)[0];
			expect(firstCall?.number).toBe("0001");
			expect(firstCall?.line).toContain("failed");
		},
		FLOW_TEST_LIMIT_MS,
	);
}
