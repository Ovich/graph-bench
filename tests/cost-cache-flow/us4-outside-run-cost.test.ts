// US4 (cost-cache#D22): a run another client starts on agent_* is priced from its state and read with no cause,
// marker or timeline; on JS its model is not in state, so each call reads "no price: model not in state".
import { afterAll, expect, test } from "bun:test";
import {
	callRowsOf,
	FLOW_TEST_LIMIT_MS,
	gbenchSession,
	servedExamples,
	skipReasonOf,
} from "./cost-cache-session";

const session = gbenchSession();
afterAll(async () => {
	await session.stop();
});
const SEEN_LIMIT_MS = 30_000;

async function startOutsideRun(url: string, graph: string) {
	const thread = (await (
		await fetch(`${url}/threads`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: "{}",
			signal: AbortSignal.timeout(10_000),
		})
	).json()) as { thread_id: string };
	await fetch(`${url}/threads/${thread.thread_id}/runs/wait`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({
			assistant_id: graph,
			input: {
				messages: [
					{
						role: "user",
						content: `Count the words of: ${crypto.randomUUID()}`,
					},
				],
			},
			metadata: { started_by: "the developer's app" },
		}),
		signal: AbortSignal.timeout(60_000),
	});
}

/** The outside run's address once its calls are read from its state, or undefined past the limit. */
async function outsideRunSeen(graph: string): Promise<string | undefined> {
	const deadline = Date.now() + SEEN_LIMIT_MS;
	while (Date.now() < deadline) {
		const listed = (await session.gbench("show", graph)).out.match(
			new RegExp(`^ {2}(${graph}/[\\w-]+) .*developer's app`, "m"),
		)?.[1];
		if (
			listed &&
			callRowsOf((await session.gbench("show", listed)).out).length >= 2
		)
			return listed;
		await Bun.sleep(1_000);
	}
	return undefined;
}

for (const example of servedExamples) {
	const graph = `agent_${example.lang}`;
	const skipped = skipReasonOf(example);
	test.skipIf(skipped !== undefined)(
		skipped
			? `US4 ${graph}: skipped, ${skipped}`
			: `US4 ${graph}: an outside run priced from its state, not followed live`,
		async () => {
			expect((await session.gbench("attach", example.url ?? "")).code).toBe(0);
			await startOutsideRun(example.url ?? "", graph);
			const run = await outsideRunSeen(graph);
			expect(run).toBeDefined();

			const cost = await session.gbench("show", `${run}`, "--cost");
			expect(cost.out).toContain("from state");
			const cache = await session.gbench("show", `${run}`, "--cache");
			expect(cache.out).toContain(
				"not followed live: no markers, no cause, no timeline",
			);
			if (example.lang === "js")
				expect(cache.out).toContain("no price: model not in state");
		},
		FLOW_TEST_LIMIT_MS,
	);
}
