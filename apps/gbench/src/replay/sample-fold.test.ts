// A replayed run's stream folded into its sample: each call's model, usage, cost and cache, summed per sample; the nodes'
// outputs in order.
import { expect, test } from "bun:test";
import type { StreamPart } from "@graph-bench/langgraph";
import { SampleFold } from "./sample-fold";

const start = (
	runId: string,
	node: string,
	label: string,
	model = "claude-haiku-5-5",
): StreamPart => ({
	event: "events",
	namespace: [],
	data: {
		event: "on_chat_model_start",
		run_id: runId,
		name: label,
		tags: [],
		metadata: {
			langgraph_node: node,
			langgraph_checkpoint_ns: `${node}:t1`,
			langgraph_step: 2,
			ls_model_name: model,
		},
		data: { input: { messages: [[{ role: "user", content: "hi" }]] } },
	},
});

const end = (
	runId: string,
	usage: { input: number; output: number; read: number; write: number },
): StreamPart => ({
	event: "events",
	namespace: [],
	data: {
		event: "on_chat_model_end",
		run_id: runId,
		metadata: {},
		data: {
			output: {
				content: "ok",
				usage_metadata: {
					input_tokens: usage.input,
					output_tokens: usage.output,
					input_token_details: {
						cache_read: usage.read,
						cache_creation: usage.write,
					},
				},
			},
		},
	},
});

test("calls priced and summed per sample; nodes' outputs kept, each with its start and time; LangGraph's own keys left out", () => {
	let clock = 100;
	const fold = new SampleFold(
		(model, usage) =>
			model ? (usage.input ?? 0) / 1000 + usage.output / 100 : null,
		() => clock,
	);
	const parts: StreamPart[] = [
		start("a", "draft", "offer.draft"),
		start("b", "draft", "brief.draft"),
		end("a", { input: 1000, output: 10, read: 800, write: 0 }),
		end("b", { input: 2000, output: 20, read: 0, write: 1500 }),
		{ event: "updates", namespace: [], data: { draft: { offer: "x" } } },
		{ event: "updates", namespace: [], data: { store: { saved: true } } },
		{ event: "updates", namespace: [], data: { __interrupt__: [] } },
	];
	for (const part of parts) {
		if (part.event === "updates") clock += 250;
		fold.part(part);
	}
	const sample = fold.sample();
	expect(
		sample.calls.map((call) => [call.node, call.label, call.model]),
	).toEqual([
		["draft", "offer.draft", "claude-haiku-5-5"],
		["draft", "brief.draft", "claude-haiku-5-5"],
	]);
	expect(sample.calls.map((call) => call.cost)).toEqual([1.1, 2.2]);
	expect(sample.calls.map((call) => call.cache)).toEqual([
		{ read: 800, write: 0 },
		{ read: 0, write: 1500 },
	]);
	expect(sample.cost).toBeCloseTo(3.3);
	expect(sample.cache).toEqual({ read: 800, write: 1500 });
	expect(sample.nodes).toEqual([
		{ node: "draft", output: { offer: "x" }, at: 0, ms: 250 },
		{ node: "store", output: { saved: true }, at: 250, ms: 250 },
	]);
	expect(fold.error).toBeUndefined();
});

test("a run's error is kept for the caller to refuse the sample", () => {
	const fold = new SampleFold(() => 0);
	fold.part({ event: "error", namespace: [], data: { message: "boom" } });
	expect(fold.error).toEqual({ text: "boom" });
	fold.part({
		event: "error",
		namespace: [],
		data: { error: "TypeError", message: "no draft" },
	});
	expect(fold.error).toEqual({ name: "TypeError", text: "no draft" });
});

test("node shapes (node-replay#D18): a node with no call, one calling a tool, two providers' models in one sample, an unpriced one counted at no cost", () => {
	const fold = new SampleFold((model, usage) =>
		model === "claude-haiku-5-5" ? usage.output / 100 : null,
	);
	const parts: StreamPart[] = [
		{ event: "updates", namespace: [], data: { route: { next: "ask" } } },
		start("a", "ask", "ask", "claude-haiku-5-5"),
		end("a", { input: 100, output: 10, read: 0, write: 0 }),
		{
			event: "updates",
			namespace: [],
			data: {
				ask: {
					messages: [
						{
							type: "ai",
							content: "",
							tool_calls: [{ name: "search", args: { q: "x" }, id: "t1" }],
						},
					],
				},
			},
		},
		{
			event: "updates",
			namespace: [],
			data: {
				tools: {
					messages: [{ type: "tool", content: "42", tool_call_id: "t1" }],
				},
			},
		},
		start("b", "answer", "answer", "gpt-5-mini"),
		end("b", { input: 50, output: 20, read: 0, write: 0 }),
		{
			event: "updates",
			namespace: [],
			data: { answer: { messages: [{ type: "ai", content: "done" }] } },
		},
	];
	for (const part of parts) fold.part(part);
	const sample = fold.sample();
	expect(sample.nodes.map((each) => each.node)).toEqual([
		"route",
		"ask",
		"tools",
		"answer",
	]);
	expect(
		sample.calls.map((call) => [call.node, call.model, call.cost]),
	).toEqual([
		["ask", "claude-haiku-5-5", 0.1],
		["answer", "gpt-5-mini", null],
	]);
	expect(sample.cost).toBeCloseTo(0.1);
});

test("T48: a call answered without counts is priced from an estimate of them, marked so; one that never answered is kept with no usage, its cost none", () => {
	const fold = new SampleFold((model, usage) =>
		model ? (usage.input ?? 0) + usage.output : null,
	);
	const noCounts: StreamPart = {
		event: "events",
		namespace: [],
		data: {
			event: "on_chat_model_end",
			run_id: "a",
			metadata: {},
			data: { output: { content: "a whole answer" } },
		},
	};
	for (const part of [
		start("a", "map", "map:key:raw"),
		noCounts,
		start("b", "map", "map:key:raw"),
		start("c", "map", "map:key:raw"),
		end("c", { input: 10, output: 2, read: 0, write: 0 }),
	])
		fold.part(part);
	const [estimated, refused, answered] = fold.sample().calls;
	expect(estimated?.usage).toMatchObject({
		reported: "whole",
		estimated: true,
	});
	const { input, output } = (estimated?.usage ?? {}) as {
		input: number;
		output: number;
	};
	expect(input).toBeGreaterThan(0);
	expect(output).toBeGreaterThan(0);
	expect(estimated?.cost).toBe(input + output);
	expect(refused).toMatchObject({ usage: null, cost: null });
	expect(answered?.cost).toBe(12);
});
