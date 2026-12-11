// US2 (calls#D26): research_* makes four calls (plan, think twice, write) and two custom events; a call it lacks is refused.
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
	const graph = `research_${example.lang}`;
	const skipped = skipReasonOf(example);
	test.skipIf(skipped !== undefined)(
		skipped
			? `US2 ${graph}: skipped, ${skipped}`
			: `US2 ${graph}: four calls, two custom events, 0009 refused`,
		async () => {
			expect((await session.gbench("attach", example.url ?? "")).code).toBe(0);
			const ran = await session.gbench("run", graph, "--input", "@example");
			expect(ran.code).toBe(0);
			const run = runAddressOf(ran.out);

			const shown = await session.gbench("show", `${run}`);
			expect(shown.code).toBe(0);
			const rows = callRowsOf(shown.out);
			const calls = rows.filter((row) => row.number !== "-");
			expect(calls.map((row) => row.number)).toEqual([
				"0001",
				"0002",
				"0003",
				"0004",
			]);
			expect(calls[0]?.line).toContain("plan");
			expect(calls[1]?.line).toContain("think");
			expect(calls[2]?.line).toContain("think");
			expect(calls[3]?.line).toContain("write");
			// one-design#D5: the trace lists calls and tools; its custom events are the Client's
			expect(rows.filter((row) => row.line.includes("custom "))).toHaveLength(
				0,
			);
			expect(shown.out).toContain("2 custom events -> gbench show");

			const usage = await session.gbench(
				"show",
				`${run}/0004`,
				"--read",
				"usage",
			);
			expect(usage.code).toBe(0);
			expect(usage.out).toMatch(/cache_creation|ephemeral_5m_input_tokens/);

			expect((await session.gbench("show", `${run}/0009`)).code).toBe(2);
		},
		FLOW_TEST_LIMIT_MS,
	);
}
