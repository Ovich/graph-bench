// US1 (cost-cache#D22): research_* run twice within a minute on one cold topic: the first run writes (plan's 1 h
// marker, think's parallel double write), the second reads every call.
import { afterAll, expect, test } from "bun:test";
import {
	cacheCallLinesOf,
	capSet,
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

for (const example of servedExamples) {
	const graph = `research_${example.lang}`;
	const skipped = skipReasonOf(example);
	test.skipIf(skipped !== undefined)(
		skipped
			? `US1 ${graph}: skipped, ${skipped}`
			: `US1 ${graph}: the first run writes with a double write, the second reads`,
		async () => {
			expect((await session.gbench("attach", example.url ?? "")).code).toBe(0);
			const input = await session.inputFile(
				`us1-${example.lang}.json`,
				coldTopicInput(`us1 ${example.lang}`),
			);
			const first = runAddressOf(
				(await session.gbench("run", graph, "--input-file", input)).out,
			);
			// run again, it is paid as that one was
			await capSet(session, 1);
			const second = runAddressOf(
				(await session.gbench("run", graph, "--input-file", input)).out,
			);

			const firstCache = await session.gbench("show", `${first}`, "--cache");
			expect(firstCache.code).toBe(0);
			const written = cacheCallLinesOf(firstCache.out);
			expect(written).toHaveLength(4);
			expect(written[0]).toMatch(/plan.*written.*first write of this prefix/);
			expect(written[0]).toMatch(/1h [1-9]/);
			expect(
				written.filter((line) => /think.*double write/.test(line)),
			).toHaveLength(1);
			expect(firstCache.out).toMatch(
				/double write: 0002, 0003 both wrote the same [\d≈ ]+ tokens/,
			);
			expect(firstCache.out).not.toContain("fix:");
			if (example.lang === "py")
				expect(written[3]).toMatch(/write.*split not reported/);

			const secondCache = await session.gbench("show", `${second}`, "--cache");
			expect(secondCache.code).toBe(0);
			const read = cacheCallLinesOf(secondCache.out);
			expect(read).toHaveLength(4);
			for (const line of read) expect(line).toMatch(/\bread [1-9]/);
			expect(secondCache.out).toMatch(/cache: [1-9]\d*% of input read/);
		},
		FLOW_TEST_LIMIT_MS,
	);
}
