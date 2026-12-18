// What a sample call was sent (node-replay T6): effort read from the captured request (Anthropic, OpenAI shapes), never
// guessed; joined to the stream's calls by node and order. A nested case keeps its own node's output and says it ran on.
import { expect, test } from "bun:test";
import type { StreamPart } from "@graph-bench/langgraph";
import { sentOfBody } from "../calls";
import type {
	CapturedCallRecord,
	CaseRecord,
	SampleCallRecord,
} from "../records";
import { SampleFold } from "./sample-fold";
import { withSent } from "./sample-sent";
import { runOnLines } from "./sample-show";

test("effort from an Anthropic request: output_config.effort and thinking; absent, nothing", () => {
	expect(
		sentOfBody({
			model: "claude-opus-5-5",
			output_config: { effort: "low" },
			thinking: { type: "enabled", budget_tokens: 1024 },
		}),
	).toEqual({ model: "claude-opus-5-5", effort: "low, thinking 1024" });
	expect(sentOfBody({ thinking: { type: "adaptive" } })).toEqual({
		effort: "thinking adaptive",
	});
	expect(sentOfBody({ model: "claude-haiku-5-5", max_tokens: 10 })).toEqual({
		model: "claude-haiku-5-5",
	});
	expect(sentOfBody("not a body")).toEqual({});
});

test("effort from an OpenAI-shaped request: reasoning.effort or reasoning_effort", () => {
	expect(sentOfBody({ model: "o5", reasoning: { effort: "high" } })).toEqual({
		model: "o5",
		effort: "high",
	});
	expect(sentOfBody({ reasoning_effort: "medium" })).toEqual({
		effort: "medium",
	});
});

const captured = (node: string, body: unknown): CapturedCallRecord =>
	({
		id: `${node}-${JSON.stringify(body)}`,
		node,
		orderInNode: 0,
		host: "127.0.0.1",
		path: "/v1/messages",
		requestHeaders: {},
		requestBody: new TextEncoder().encode(JSON.stringify(body)),
		startedAt: "",
		retry: 0,
		pid: 1,
	}) as CapturedCallRecord;

const call = (node: string, model?: string): SampleCallRecord => ({
	node,
	...(model ? { model } : {}),
	usage: {},
	cost: 0,
	cache: { read: 0, write: 0 },
});

test("joined by node and order: each call its own request's effort; a call with no capture, or none asked, shows none", () => {
	const joined = withSent(
		[
			call("plan", "claude-haiku-5-5"),
			call("think"),
			call("think"),
			call("write"),
		],
		[
			captured("think", {
				model: "claude-opus-5-5",
				output_config: { effort: "low" },
			}),
			captured("think", {
				model: "claude-opus-5-5",
				output_config: { effort: "high" },
			}),
			captured("plan", { model: "claude-haiku-5-5" }),
		],
	);
	expect(joined.map((each) => [each.node, each.model, each.effort])).toEqual([
		["plan", "claude-haiku-5-5", undefined],
		["think", "claude-opus-5-5", "low"],
		["think", "claude-opus-5-5", "high"],
		["write", undefined, undefined],
	]);
});

test("a nested case keeps its node's output only, and says the subgraph ran on", () => {
	const fold = new SampleFold(() => 0);
	const parts: StreamPart[] = [
		{ event: "metadata", namespace: [], data: { run_id: "run-1" } },
		{
			event: "updates",
			namespace: ["refine:t1"],
			data: { polish: { text: "p" } },
		},
		{
			event: "updates",
			namespace: ["refine:t1"],
			data: { check: { ok: true } },
		},
		{ event: "updates", namespace: [], data: { refine: { text: "r" } } },
	];
	for (const part of parts) fold.part(part);
	expect(fold.runId).toBe("run-1");
	const nested = {
		node: "polish",
		parent: { node: "refine", values: {}, asNode: "plan" },
	} as CaseRecord;
	expect(
		fold
			.sample((node) => node === "polish")
			.nodes.map(({ node, output }) => ({ node, output })),
	).toEqual([{ node: "polish", output: { text: "p" } }]);
	expect(runOnLines(nested)).toEqual([
		"polish is inside refine: the subgraph ran on to its end; only polish's output is kept",
	]);
	expect(runOnLines({ node: "write" } as CaseRecord)).toEqual([]);
});

test("GP1 GUI-9: a call's request is the body as sent, tools and parameters with the messages, when the capture holds it", () => {
	const body = {
		model: "claude-haiku-5-5",
		max_tokens: 256,
		tools: [{ name: "search" }],
		messages: [{ role: "user", content: "hi" }],
	};
	const [joined] = withSent([call("write")], [captured("write", body)]);
	expect(joined?.request).toEqual(body);
	const [alone] = withSent([call("write")], []);
	expect(alone?.request).toBeUndefined();
});
