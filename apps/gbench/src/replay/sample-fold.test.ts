// A replayed run's stream folded into its sample: each call's model, usage, cost and cache, summed per sample; the nodes'
// outputs in order.
import { expect, test } from "bun:test";
import type { StreamPart } from "@graph-bench/langgraph";
import { SampleFold } from "./sample-fold";

const start = (runId: string, node: string, label: string): StreamPart => ({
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
			ls_model_name: "claude-haiku-5-5",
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
		start("a", "settle", "offer.settle"),
		start("b", "settle", "brief.settle"),
		end("a", { input: 1000, output: 10, read: 800, write: 0 }),
		end("b", { input: 2000, output: 20, read: 0, write: 1500 }),
		{ event: "updates", namespace: [], data: { settle: { offer: "x" } } },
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
		["settle", "offer.settle", "claude-haiku-5-5"],
		["settle", "brief.settle", "claude-haiku-5-5"],
	]);
	expect(sample.calls.map((call) => call.cost)).toEqual([1.1, 2.2]);
	expect(sample.calls.map((call) => call.cache)).toEqual([
		{ read: 800, write: 0 },
		{ read: 0, write: 1500 },
	]);
	expect(sample.cost).toBeCloseTo(3.3);
	expect(sample.cache).toEqual({ read: 800, write: 1500 });
	expect(sample.nodes).toEqual([
		{ node: "settle", output: { offer: "x" }, at: 0, ms: 250 },
		{ node: "store", output: { saved: true }, at: 250, ms: 250 },
	]);
	expect(fold.error).toBeUndefined();
});

test("a run's error is kept for the caller to refuse the sample", () => {
	const fold = new SampleFold(() => 0);
	fold.part({ event: "error", namespace: [], data: { message: "boom" } });
	expect(fold.error).toBe("boom");
});
