// A call's reply as the model gave it (large-state#D5, #D16), custom events folded (D6), its tools (D7) and its
// cached prefix's end (D8), read through the calls' read API.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TOOLS_FROM_TOOL_USE } from "@graph-bench/contracts";
import { Records } from "../records";
import { Calls } from ".";
import { CallReading } from "./reading";

const clock = () => new Date("2026-12-06T10:00:00Z");

function recordsWith() {
	const home = mkdtempSync(join(tmpdir(), "gbench-call-reply-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock });
	const run = { graphId: "agent_js", name: "r1" };
	records.runs.create({
		...run,
		threadId: "t1",
		runId: "run-1",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
		startedAt: clock().toISOString(),
	});
	return { records, run, context: { records } };
}

const placed = {
	langgraph_node: "draft",
	langgraph_checkpoint_ns: "",
	langgraph_step: 1,
};

const eventPart = (event: string, data: unknown) => ({
	event: "events",
	namespace: [],
	data: { event, run_id: "lc-1", metadata: placed, data },
});

const chunk = (content: unknown[], tool_call_chunks: unknown[] = []) =>
	eventPart("on_chat_model_stream", {
		chunk: { content, tool_call_chunks, id: "msg_1" },
	});

const TEXT_DELTAS = ["Re", "quire", "ments ", "read."];

test("a stream of text deltas and input_json deltas, no thinking, is one text block and one tool_use with parsed input", () => {
	const { context, run } = recordsWith();
	const fold = Calls.follow(context, run);
	const at = clock().getTime();
	fold.part(
		eventPart("on_chat_model_start", {
			input: { messages: [[{ role: "user", content: "go" }]] },
		}),
		at,
	);
	for (const text of TEXT_DELTAS)
		fold.part(chunk([{ index: 0, type: "text_delta", text }]), at + 1);
	fold.part(
		chunk([
			{ index: 1, type: "tool_use", id: "toolu_1", name: "save", input: "" },
		]),
		at + 2,
	);
	for (const input of ['{"ids":', '["R1",', '"R2"]}'])
		fold.part(chunk([{ index: 1, type: "input_json_delta", input }]), at + 3);
	// the end as the field project's showed it: one content block per streamed delta
	fold.part(
		eventPart("on_chat_model_end", {
			output: {
				type: "ai",
				id: "msg_1",
				content: TEXT_DELTAS.map((text) => ({ type: "text", text })),
				response_metadata: { stop_reason: "tool_use" },
				usage_metadata: { input_tokens: 10, output_tokens: 5 },
			},
		}),
		at + 4,
	);
	const detail = CallReading.detail(context, run, 1);
	expect(detail?.response.map((block) => [block.address, block.type])).toEqual([
		["response.content[0]", "text"],
		["response.content[1]", "tool_use"],
	]);
	expect(detail?.response[0]?.text).toBe("Requirements read.");
	expect(detail?.response[1]?.text).toBe('save {"ids":["R1","R2"]}');
	expect(detail?.stopReason).toBe("tool_use");
	expect(detail?.row.streamed).toBe(true);
	expect(detail?.tools).toEqual({ from: "tool_use", names: ["save"] });
});

test("a reply stored before D5, one part per delta, is re-assembled when read", () => {
	const { context, run, records } = recordsWith();
	records.calls.add(run, {
		kind: "model",
		n: 1,
		lcRunId: "lc-old",
		node: "draft",
		path: [],
		step: 1,
		context: [{ role: "user", parts: [{ type: "text", text: "go" }] }],
		response: {
			role: "assistant",
			parts: [
				{ type: "thinking", text: "" },
				...TEXT_DELTAS.map((text) => ({ type: "text", text })),
				{ type: "tool_use", name: "save", input: "", id: "toolu_1" },
				{ type: "json", value: { type: "input_json_delta", input: '{"a":1}' } },
			],
			stopReason: "tool_use",
		},
		state: "ended",
		source: "live",
	});
	const detail = CallReading.detail(context, run, 1);
	expect(detail?.response.map((block) => block.text)).toEqual([
		"Requirements read.",
		'save {"a":1}',
	]);
	expect(CallReading.summary(context, run)).toEqual({ calls: 1, tools: 1 });
});

test("consecutive custom text events of one node are one row, their text joined (D6)", () => {
	const { context, run } = recordsWith();
	const fold = Calls.follow(context, run);
	for (const text of ["Hel", "lo"])
		fold.part(
			{ event: "custom", namespace: ["draft:1"], data: { kind: "text", text } },
			clock().getTime(),
		);
	fold.part(
		{ event: "custom", namespace: ["draft:1"], data: { kind: "progress" } },
		clock().getTime(),
	);
	expect(
		CallReading.rows(context, run).map((row) => [row.customKind, row.preview]),
	).toEqual([
		["text", "Hello"],
		["progress", '{"kind":"progress"}'],
	]);
});

test("without markers the cached prefix's end is inferred from the token counts, on the block where it falls (D8)", () => {
	const { context, run, records } = recordsWith();
	records.calls.add(run, {
		kind: "model",
		n: 1,
		lcRunId: "lc-cache",
		node: "draft",
		path: [],
		step: 1,
		context: [
			{ role: "system", parts: [{ type: "text", text: "s".repeat(400) }] },
			{ role: "user", parts: [{ type: "text", text: "u".repeat(400) }] },
		],
		usage: {
			input_tokens: 250,
			output_tokens: 1,
			input_token_details: { cache_read: 150, cache_creation: 0 },
		},
		state: "ended",
		source: "live",
	});
	const detail = CallReading.detail(context, run, 1);
	expect(detail?.cachedPrefixEnd).toEqual({
		address: "messages[0].content[0]",
		inferred: true,
	});
	expect(detail?.tools).toEqual({ from: "tool_use", names: [] });
	expect(TOOLS_FROM_TOOL_USE).toContain("definitions not captured");
});

test("a call with an end and no chunks is taken whole and is not streamed; one with chunks is streamed", () => {
	const { context, run } = recordsWith();
	const fold = Calls.follow(context, run);
	const at = clock().getTime();
	fold.part(
		eventPart("on_chat_model_start", {
			input: { messages: [[{ role: "user", content: "go" }]] },
		}),
		at,
	);
	fold.part(
		eventPart("on_chat_model_end", {
			output: {
				type: "ai",
				id: "msg_1",
				content: [{ type: "text", text: "invoked whole" }],
				response_metadata: { stop_reason: "end_turn" },
				usage_metadata: { input_tokens: 4, output_tokens: 2 },
			},
		}),
		at + 100,
	);
	const detail = CallReading.detail(context, run, 1);
	expect(detail?.response.map((block) => block.text)).toEqual([
		"invoked whole",
	]);
	expect(detail?.row.streamed).toBe(false);
	expect(detail?.row.firstTokenMs).toBeUndefined();
});

test("a call's --read response.text reads as a try's: the text blocks joined, a structured answer pretty and parsed", () => {
	const { context, run } = recordsWith();
	const fold = Calls.follow(context, run);
	const at = clock().getTime();
	fold.part(
		eventPart("on_chat_model_start", {
			input: { messages: [[{ role: "user", content: "go" }]] },
		}),
		at,
	);
	fold.part(
		eventPart("on_chat_model_end", {
			output: {
				type: "ai",
				id: "msg_1",
				content: [
					{ type: "thinking", thinking: "plan the jobs" },
					{ type: "text", text: '{"jobs":[{"target":"headline"}]}' },
				],
				response_metadata: { stop_reason: "end_turn" },
				usage_metadata: { input_tokens: 10, output_tokens: 5 },
			},
		}),
		at + 1,
	);
	const row = context.records.runs.get(run);
	if (!row) throw new Error("no run");
	const answer = CallReading.show(context as never, row, "0001", {
		read: "response.text",
	});
	expect(answer.text).toContain('"target": "headline"');
	expect((answer.data as { read: unknown }).read).toEqual({
		"response.text": { jobs: [{ target: "headline" }] },
	});
	const miss = CallReading.show(context as never, row, "0001", {
		read: "response.content[5].text",
	});
	expect(miss.text).toContain("no content[5]; text is at content[1]");
});
