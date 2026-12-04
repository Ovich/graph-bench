// US4 (calls#D26): a run another client starts on agent_* has its two calls read from its state once it has ended.
import { afterAll, expect, test } from "bun:test";
import {
	callRowsOf,
	FLOW_TEST_LIMIT_MS,
	gbenchSession,
	servedExamples,
	skipReasonOf,
} from "./gbench-session";

const session = gbenchSession();
afterAll(async () => {
	await session.stop();
});
const SEEN_LIMIT_MS = 30_000;
// The instance's watch does not see a run that starts and ends in its first seconds after attach (reported to the
// orchestrator, T3 review); the outside run starts once it has settled.
const WATCH_SETTLE_MS = 5_000;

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
					{ role: "user", content: "Count the words of: the quick brown fox" },
				],
			},
			metadata: { started_by: "the developer's app" },
		}),
		signal: AbortSignal.timeout(60_000),
	});
}

for (const example of servedExamples) {
	const graph = `agent_${example.lang}`;
	const skipped = skipReasonOf(example);
	test.skipIf(skipped !== undefined)(
		skipped
			? `US4 ${graph}: skipped, ${skipped}`
			: `US4 ${graph}: an outside run's calls from its state`,
		async () => {
			expect((await session.gbench("attach", example.url ?? "")).code).toBe(0);
			await Bun.sleep(WATCH_SETTLE_MS);
			await startOutsideRun(example.url ?? "", graph);

			const deadline = Date.now() + SEEN_LIMIT_MS;
			let rows: ReturnType<typeof callRowsOf> = [];
			while (Date.now() < deadline) {
				const listed = (await session.gbench("show", graph)).out.match(
					new RegExp(`^ {2}(${graph}/[\\w-]+) .*developer's app`, "m"),
				)?.[1];
				rows = listed
					? callRowsOf((await session.gbench("show", listed)).out)
					: [];
				if (rows.length >= 2) break;
				await Bun.sleep(1_000);
			}
			expect(rows.map((row) => row.number)).toEqual(["0001", "0002"]);
		},
		FLOW_TEST_LIMIT_MS,
	);
}
