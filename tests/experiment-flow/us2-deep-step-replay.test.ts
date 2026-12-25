// A step two subgraph levels down (`deep_js`'s `write`, inside `chapter` → `section`) is extracted from a run's streamed
// checkpoints and tasks, as the bench records them, and replayed: each level's state written, the run started at the
// top, the sample's output the step's own. The JS example on the stand-in for Anthropic, $0.
import { expect, test } from "bun:test";
import { casesOfRun } from "../../apps/gbench/src/cases";
import type { RunRow } from "../../apps/gbench/src/records";
import { Replay, type ReplayTarget } from "../../apps/gbench/src/replay";
import { type ServerConnection, Threads } from "../../packages/langgraph";
import { servedExamples, skipReasonOf } from "../calls-flow/gbench-session";
import { recordedRun } from "./recorded-run";

const js = servedExamples[0];
const skipped = skipReasonOf(js);
const STAND_IN_TEXT = "The stand-in answers in six tokens.";

test.skipIf(skipped !== undefined)(
	skipped
		? `js: skipped, ${skipped}`
		: "js: a step two subgraph levels down is extracted and replays, its output its own",
	async () => {
		const server: ServerConnection = { url: js.url ?? "", headers: {} };
		const thread = await Threads.create(server);
		const run = {
			graphId: "deep_js",
			name: "r1",
			threadId: thread.thread_id,
			startedAt: new Date().toISOString(),
			config: {},
		} as unknown as RunRow;
		const { cases, refused } = casesOfRun(
			{
				run,
				...(await recordedRun(server, thread.thread_id, {
					assistantId: "deep_js",
					input: { topic: "depth" },
				})),
				calls: [],
			},
			{ node: "write", requires: [] },
		);
		expect(refused).toEqual([]);
		const [found] = cases;
		expect(found?.parent?.node).toBe("chapter");
		expect(found?.parent?.inner?.node).toBe("section");
		if (!found) return;
		const target = {
			version: { name: "original", commit: "HEAD" },
			connection: server,
			assistantId: "deep_js",
			steps: ["intake", "chapter", "finish"],
		} as unknown as ReplayTarget;
		const sample = await Replay.replayOnce(
			target,
			{ ...found, name: "r1", added: "" },
			{ id: "s1", priceOf: () => 0 },
		);
		expect(sample.nodes.map(({ node }) => node)).toEqual(["write"]);
		expect(sample.nodes[0]?.output).toEqual({ text: STAND_IN_TEXT });
		expect(sample.calls).toHaveLength(1);
	},
	120_000,
);
