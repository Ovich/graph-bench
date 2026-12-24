// A review run stops at its interrupt and resumes to success, against each served example (see-graph#D36):
// their URLs from GBENCH_EXAMPLE_JS / GBENCH_EXAMPLE_PY, skipped, saying so, when unset.
import { expect, test } from "bun:test";
import type { ServerConnection } from "../agent-server";
import {
	pendingInterruptOf,
	RunStream,
	Runs,
	resumeStartOf,
	type StreamPart,
	Threads,
} from ".";

const examples = [
	{
		graphId: "review_js",
		url: process.env.GBENCH_EXAMPLE_JS,
		variable: "GBENCH_EXAMPLE_JS",
	},
	{
		graphId: "review_py",
		url: process.env.GBENCH_EXAMPLE_PY,
		variable: "GBENCH_EXAMPLE_PY",
	},
];

async function partsOf(
	stream: AsyncIterable<StreamPart>,
): Promise<StreamPart[]> {
	const parts: StreamPart[] = [];
	for await (const part of stream) parts.push(part);
	return parts;
}

const streamed = {
	streamMode: ["values", "updates", "tasks", "checkpoints"] as const,
	streamSubgraphs: true,
	streamResumable: true,
	metadata: { started_by: "graph-bench tests" },
};

for (const { graphId, url, variable } of examples) {
	const name = url
		? `${graphId}: a run stops at its interrupt, the resume ends it success`
		: `${graphId}: skipped, ${variable} unset`;
	test.skipIf(!url)(
		name,
		async () => {
			const server: ServerConnection = { url: url ?? "", headers: {} };
			const thread = await Threads.create(server);
			const firstParts = await partsOf(
				RunStream.start(server, thread.thread_id, {
					...streamed,
					streamMode: [...streamed.streamMode],
					assistantId: graphId,
					input: {},
				}),
			);
			expect(firstParts[0]?.event).toBe("metadata");
			expect(firstParts.every((part) => part.event !== "error")).toBe(true);

			const interrupted = pendingInterruptOf(
				await Threads.get(server, thread.thread_id),
				await Threads.state(server, thread.thread_id),
			);
			expect(interrupted).toEqual({
				kind: "dynamic",
				node: "approve",
				value: { question: "Publish this draft?", answer_with: "yes or no" },
			});
			if (!interrupted) return;

			const resumedParts = await partsOf(
				RunStream.start(server, thread.thread_id, {
					...streamed,
					streamMode: [...streamed.streamMode],
					assistantId: graphId,
					...resumeStartOf(interrupted, "yes"),
				}),
			);
			expect(resumedParts.some((part) => part.namespace.length > 0)).toBe(true);
			expect((await Threads.get(server, thread.thread_id)).status).toBe("idle");
			const runs = await Runs.list(server, thread.thread_id);
			expect(runs.map((run) => run.status)).toEqual(["success", "success"]);
			const lastRunId = runs.at(-1)?.run_id ?? "";
			expect((await Runs.get(server, thread.thread_id, lastRunId)).status).toBe(
				"success",
			);
			const finalValues = (await Threads.state(server, thread.thread_id))
				.values as { published: string[] };
			expect(finalValues.published).toHaveLength(2);
			expect(
				(await Threads.history(server, thread.thread_id)).length,
			).toBeGreaterThan(0);
			const found = await Threads.search(server, {
				limit: 5,
				sortBy: "updated_at",
			});
			expect(found.some((each) => each.thread_id === thread.thread_id)).toBe(
				true,
			);
		},
		30_000,
	);
}
