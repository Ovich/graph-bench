// run-node#1247: `run <graph> --node <node>` runs one node alone on the input given, stops after it, and is recorded.
import { afterAll, beforeAll, expect, test } from "bun:test";
import {
	capSet,
	FLOW_TEST_LIMIT_MS,
	gbenchSession,
	runAddressOf,
	servedExamples,
	skipReasonOf,
} from "./gbench-session";

const session = gbenchSession();
const js = servedExamples[0];
const py = servedExamples[1];
afterAll(async () => {
	await session.stop();
});
beforeAll(async () => {
	const served = servedExamples.filter(
		(example) => skipReasonOf(example) === undefined,
	);
	if (served.length === 0) return;
	for (const example of served)
		await session.gbench("attach", example.url ?? "");
	await session.gbench("record", "on", "--ok", "yes");
	// a graph run again is paid as its last run was
	await capSet(session, 1);
}, FLOW_TEST_LIMIT_MS);

/** What a Send-reached, a plain and a sink node take, per language (the research graph's own field names). */
const inputs = {
	js: {
		research: { researchTopic: "t", part: "t · part 1" },
		plan: { topic: "t", fanout: 1 },
	},
	py: {
		research: { research_topic: "t", part: "t · part 1" },
		plan: { topic: "t", fanout: 1 },
	},
};

for (const example of [js, py]) {
	const skipped = skipReasonOf(example);
	const graph = `research_${example.lang}`;
	const given = inputs[example.lang];
	test.skipIf(skipped !== undefined)(
		`run-node ${graph}: a Send-reached node, a plain node and a sink node each run alone and stop after`,
		async () => {
			const research = await session.gbench(
				"run",
				graph,
				"--node",
				"research",
				"--input-file",
				await session.inputFile(`${graph}-research.json`, given.research),
			);
			expect(research.code).toBe(0);
			expect(research.out).toContain("stopped after research");
			expect(research.out).toContain("seeded as write");
			expect(research.out).toContain("research wrote:");
			const run = runAddressOf(research.out) ?? "";
			const shown = await session.gbench("show", run);
			expect(shown.out).toContain("started at research");
			const lab = await session.gbench(
				"lab",
				`${run}/0001`,
				"--as",
				`node-${example.lang}`,
			);
			expect(lab.code).toBe(0);

			const plan = await session.gbench(
				"run",
				graph,
				"--node",
				"plan",
				"--input-file",
				await session.inputFile(`${graph}-plan.json`, given.plan),
			);
			expect(plan.code).toBe(0);
			expect(plan.out).toContain("stopped after plan");

			const write = await session.gbench(
				"run",
				graph,
				"--node",
				"write",
				"--input-file",
				await session.inputFile(`${graph}-write.json`, {
					topic: "t",
					notes: ["n"],
				}),
			);
			expect(write.code).toBe(0);
			expect(write.out).toContain("stopped after write");
		},
		FLOW_TEST_LIMIT_MS,
	);
	// T75: on the Python server (langgraph 1.2.25, api 0.19.3) the goto's Send that asks shows in no task of the thread's
	// state, only in the thread's interrupts: read there at the node run's node
	test.skipIf(skipped !== undefined)(
		`run-node review_${example.lang}: a node that asks (interrupt()) waits as any run, its resume offered`,
		async () => {
			const approve = await session.gbench(
				"run",
				`review_${example.lang}`,
				"--node",
				"approve",
				"--input",
				'{"topic":"t","draft":"d"}',
			);
			expect(approve.code).toBe(6);
			expect(approve.out).toContain("asking at approve");
			expect(approve.out).toContain("gbench resume");
			// the answer reaches the node: "no" ends the review
			const resumed = await session.gbench(
				"resume",
				runAddressOf(approve.out) ?? "",
				"--value",
				"no",
			);
			expect(resumed.code).toBe(0);
		},
		FLOW_TEST_LIMIT_MS,
	);
	test.skipIf(skipped !== undefined)(
		`run-node agent_${example.lang}: a ReAct router is the seed when the seed ends it, refused when it routes to tools`,
		async () => {
			const node = example.lang === "js" ? "callModel" : "call_model";
			const ends = await session.gbench(
				"run",
				`agent_${example.lang}`,
				"--node",
				node,
				"--input",
				'{"messages":[{"role":"user","content":"hi"}]}',
				"--state-file",
				await session.inputFile(`agent-${example.lang}-ends.json`, {
					messages: [
						{ role: "user", content: "hi" },
						{ role: "assistant", content: "done" },
					],
				}),
			);
			expect(ends.out).toContain(`seeded as ${node}`);
			const tools = await session.gbench(
				"run",
				`agent_${example.lang}`,
				"--node",
				node,
				"--input",
				'{"messages":[{"role":"user","content":"hi"}]}',
				"--state-file",
				await session.inputFile(`agent-${example.lang}-tools.json`, {
					messages: [
						{ role: "user", content: "hi" },
						{
							role: "assistant",
							content: "",
							tool_calls: [{ id: "c1", name: "word_count", args: {} }],
						},
					],
				}),
			);
			expect(tools.code).toBe(2);
			expect(tools.out).toContain("--node needs the seed to end the graph");
		},
		FLOW_TEST_LIMIT_MS,
	);
}

test.skipIf(skipReasonOf(js) !== undefined)(
	"run-node research_js: --continue runs on, --state-file seeds, refusals, the thread not waiting",
	async () => {
		// the router reads the thread's channels: the seed gives it the fanout, so the graph goes on after plan
		const continued = await session.gbench(
			"run",
			"research_js",
			"--node",
			"plan",
			"--input",
			'{"topic":"t","fanout":1}',
			"--state-file",
			await session.inputFile("research-fanout.json", {
				topic: "t",
				fanout: 1,
			}),
			"--continue",
		);
		expect(continued.code).toBe(0);
		expect(continued.out).toContain("success");
		expect(continued.out).not.toContain("stopped after");

		// a list channel the seed fills arrives once (the seed is written once, on the candidate)
		const seeded = await session.gbench(
			"run",
			"research_js",
			"--node",
			"research",
			"--input",
			'{"researchTopic":"t","part":"p"}',
			"--state-file",
			await session.inputFile("research-seed.json", { notes: ["seeded"] }),
			"--label",
			"listed",
		);
		expect(seeded.code).toBe(0);
		const notes = await session.gbench(
			"show",
			"research_js/listed",
			"--read",
			"notes",
		);
		expect(notes.out.match(/"seeded"/g)?.length).toBe(1);

		const refusals: Array<[string[], string]> = [
			[["--node", "nope", "--input", "{}"], "no node nope"],
			[["--node", "plan", "--input", "[1]"], "JSON object"],
			[["--node", "plan", "--input", "@last"], "node's own input"],
			[
				["--node", "plan", "--input", "{}", "--interrupt-after", "plan"],
				"stops after the node",
			],
			[["--node", "plan", "--input", "{}", "--thread", "x"], "its own thread"],
		];
		for (const [flags, words] of refusals) {
			const refused = await session.gbench("run", "research_js", ...flags);
			expect(refused.code).toBe(2);
			expect(refused.out).toContain(words);
		}

		const interrupted = await session.gbench("show", "@interrupted");
		expect(interrupted.out).not.toContain("stopped after");
	},
	FLOW_TEST_LIMIT_MS,
);

test.skipIf(skipReasonOf(js) !== undefined)(
	"run-node nested_js: a subgraph's inner node is refused, naming the top-level nodes",
	async () => {
		const inner = await session.gbench(
			"run",
			"nested_js",
			"--node",
			"outline",
			"--input",
			"{}",
		);
		expect(inner.code).toBe(2);
		expect(inner.out).toContain("--node takes a top-level node");
	},
	FLOW_TEST_LIMIT_MS,
);
