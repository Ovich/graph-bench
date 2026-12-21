// A step inside a subgraph reached by `Send` (`research_js`'s `think`, inside `research`): what `--check` finds of it and
// what `start` does agree. Sent several times in one step, it is refused when its cases are drawn, with the reason, so
// `--check` says it; sent once, the server's drawing passes the replay's check and the replay runs it. The JS example on
// the stand-in for Anthropic, $0.
import { expect, test } from "bun:test";
import { casesOfRun } from "../../apps/gbench/src/cases";
import type { RunRow } from "../../apps/gbench/src/records";
import { Replay, type ReplayTarget } from "../../apps/gbench/src/replay";
import {
	AgentServer,
	type ServerConnection,
	Threads,
} from "../../packages/langgraph";
import { servedExamples, skipReasonOf } from "../calls-flow/gbench-session";
import { recordedRun } from "./recorded-run";

const js = servedExamples[0];
const skipped = skipReasonOf(js);
const STAND_IN_TEXT = "The stand-in answers in six tokens.";

/** `think`'s cases of one run of `research_js`, `fanout` parts sent. */
async function thinkCases(server: ServerConnection, fanout: number) {
	const thread = await Threads.create(server);
	const run = {
		graphId: "research_js",
		name: "r1",
		threadId: thread.thread_id,
		startedAt: new Date().toISOString(),
		config: {},
	} as unknown as RunRow;
	const recorded = await recordedRun(server, thread.thread_id, {
		assistantId: "research_js",
		input: { topic: `send ${fanout}`, fanout },
	});
	return casesOfRun(
		{ run, ...recorded, calls: [] },
		{ node: "think", requires: [] },
	);
}

test.skipIf(skipped !== undefined)(
	skipped
		? `js: skipped, ${skipped}`
		: "js: a step inside a Send fan-out is refused with its reason when drawn; sent once, its check passes and it replays",
	async () => {
		const server: ServerConnection = { url: js.url ?? "", headers: {} };
		const fanOut = await thinkCases(server, 2);
		expect(fanOut.cases).toEqual([]);
		expect(fanOut.refused.map(({ why }) => why)).toEqual([
			"it runs inside research, which ran 2 times in one step (a Send fan-out): not replayed",
			"it runs inside research, which ran 2 times in one step (a Send fan-out): not replayed",
		]);

		const { cases, refused } = await thinkCases(server, 1);
		expect(refused).toEqual([]);
		const [found] = cases;
		expect(found?.parent?.node).toBe("research");
		if (!found) return;
		const drawn = await AgentServer.graph(server, "research_js", {
			xray: true,
		});
		// the server draws no insides of the subgraph a Send reaches: the replay's check passes it by its own node
		const ids = drawn.nodes.map(({ id }) => id);
		expect(ids).toContain("research");
		expect(ids.filter((id) => id.startsWith("research:"))).toEqual([]);
		const target = {
			version: { name: "original", commit: "HEAD" },
			connection: server,
			assistantId: "research_js",
			steps: ["plan", "research", "write"],
		} as unknown as ReplayTarget;
		const sample = await Replay.replayOnce(
			target,
			{ ...found, name: "r1", added: "" },
			{ id: "s1", priceOf: () => 0 },
		);
		expect(sample.nodes.map(({ node }) => node)).toEqual(["think"]);
		expect(sample.nodes[0]?.output).toEqual({ notes: [STAND_IN_TEXT] });
		expect(sample.calls).toHaveLength(1);
	},
	120_000,
);
