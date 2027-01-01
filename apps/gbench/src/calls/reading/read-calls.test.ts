// A run's calls as the readers read them (capture-hook#D8, US3-US5): each stream call overlaid by what the hook captured of
// it, the calls only the hook saw numbered on, a stream call the hook did not see said so. Fixtures are capture files in the
// hook's format (`capture/FORMAT.md`).
import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { REQUEST_NOT_CAPTURED } from "@graph-bench/contracts";
import { Calls } from "..";
import {
	callLines,
	folderWith,
	NOW,
	runWithModelCalls,
	tagsOf,
} from "../capture-fixture-files";
import { CallReading } from ".";

const REQUEST = {
	model: "claude-haiku-5-5",
	max_tokens: 2048,
	temperature: 0.5,
	top_p: 0.9,
	system: [
		{ type: "text", text: "You count words." },
		{
			type: "text",
			text: "Be brief.",
			cache_control: { type: "ephemeral", ttl: "1h" },
		},
	],
	messages: [
		{ role: "user", content: "How many words: the quick fox?" },
		{
			role: "assistant",
			content: [
				{ type: "tool_use", id: "t1", name: "count", input: { text: "x" } },
			],
		},
		{
			role: "user",
			content: [
				{
					type: "tool_result",
					tool_use_id: "t1",
					content: "3",
					cache_control: { type: "ephemeral" },
				},
			],
		},
	],
	tools: [
		{
			name: "count",
			description: "counts words",
			input_schema: { type: "object" },
		},
	],
	tool_choice: { type: "auto" },
	thinking: { type: "enabled", budget_tokens: 1024 },
	output_config: { effort: "high" },
};

const answer = (usage: object) =>
	[
		`event: message_start\ndata: ${JSON.stringify({ type: "message_start", message: { id: "m", role: "assistant", content: [], usage } })}\n\n`,
		'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n',
		'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"three"}}\n\n',
		'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":4}}\n\n',
		'event: message_stop\ndata: {"type":"message_stop"}\n\n',
	].join("");

const USAGE = {
	input_tokens: 20,
	cache_read_input_tokens: 100,
	cache_creation_input_tokens: 0,
	output_tokens: 1,
};

/** A run whose `think` call the hook saw (after one retry) and whose `act` call it did not, plus a call only the hook saw. */
function runSeenByHook() {
	const folder = folderWith();
	const run = runWithModelCalls(folder.records, ["think", "act"]);
	writeFileSync(
		folder.file(5),
		`${[
			...callLines(
				5,
				1,
				NOW - 900,
				tagsOf("think", { task_id: "task-think" }),
				{
					retry: 0,
					request: JSON.stringify(REQUEST),
				},
			),
			...callLines(
				5,
				2,
				NOW - 800,
				tagsOf("think", { task_id: "task-think" }),
				{
					retry: 1,
					request: JSON.stringify(REQUEST),
					body: Buffer.from(answer(USAGE)),
				},
			),
			...callLines(5, 3, NOW - 500, tagsOf("elsewhere"), {
				request: JSON.stringify({
					model: "claude-haiku-5-5",
					max_tokens: 9,
					messages: [{ role: "user", content: "side call" }],
				}),
				body: Buffer.from(answer({ input_tokens: 3, output_tokens: 1 })),
			}),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(folder.records, folder.intake);
	return { ...folder, run };
}

test("a captured call carries its request as sent, its response and usage, its retries", () => {
	const { records, run } = runSeenByHook();
	const detail = CallReading.detail({ records }, run, 1);
	expect(detail?.capture).toBe("exact");
	expect(detail?.row).toMatchObject({
		capture: "exact",
		inputTokens: 120,
		outputTokens: 4,
	});
	expect(detail?.tools).toEqual({
		from: "request",
		definitions: REQUEST.tools,
	});
	expect(detail?.parameters).toEqual({
		model: "claude-haiku-5-5",
		maxTokens: 2048,
		temperature: 0.5,
		notInStream: [],
		toolChoice: { type: "auto" },
		thinking: { type: "enabled", budget_tokens: 1024 },
		effort: "high",
		otherParams: { top_p: 0.9 },
	});
	// every cache_control as sent, the prefix ends on the last real one
	expect(
		detail?.context.map((block) => [block.address, !!block.cacheMarker]),
	).toEqual([
		["system[0]", false],
		["system[1]", true],
		["messages[0].content[0]", false],
		["messages[1].content[0]", false],
		["messages[2].content[0]", true],
	]);
	expect(detail?.cachedPrefixEnd).toEqual({
		address: "messages[2].content[0]",
		inferred: false,
	});
	expect(detail?.response.map((block) => block.text)).toEqual(["three"]);
	expect(detail?.stopReason).toBe("end_turn");
	expect(detail?.captured).toMatchObject({
		host: "127.0.0.1:2170",
		path: "/v1/messages",
		status: 200,
		attempts: [{ retry: 0 }, { retry: 1 }],
	});
	expect(detail?.captured?.requestHeaders["x-api-key"]).toBe("[redacted]");
});

test("a row carries the task id when the hook saw the call, and none otherwise", () => {
	const { records, run } = runSeenByHook();
	expect(CallReading.detail({ records }, run, 1)?.row.taskId).toBe(
		"task-think",
	);
	const unseen = CallReading.detail({ records }, run, 2)?.row;
	expect(unseen).toBeDefined();
	expect(unseen).not.toHaveProperty("taskId");
});

test("show names a hooked call's task once, and a call with none names none", () => {
	const { records, run } = runSeenByHook();
	const row = records.runs.get(run);
	if (!row) throw new Error("no run");
	const shown = CallReading.show({ records }, row, "0001").text;
	expect(shown.match(/task task-think/g)).toHaveLength(1);
	expect(CallReading.show({ records }, row, "0002").text).not.toContain(
		"task ",
	);
});

test("a stream call the hook did not see says so, and keeps what the stream carries", () => {
	const { records, run } = runSeenByHook();
	const detail = CallReading.detail({ records }, run, 2);
	expect(detail?.capture).toBe("stream");
	expect(detail?.captured).toBeUndefined();
	expect(detail?.parameters.notInStream).toEqual([
		"tools",
		"tool_choice",
		"thinking or effort",
	]);
	expect(detail?.tools).toEqual({ from: "tool_use", names: [] });
});

test("a call only the hook saw is listed under its run, numbered after the stream's, and counted", () => {
	const { records, run } = runSeenByHook();
	const rows = CallReading.rows({ records }, run);
	expect(rows.map((row) => [row.number, row.capture, row.node])).toEqual([
		["0001", "exact", "think"],
		["0002", "stream", "act"],
		["0003", "exact", "elsewhere"],
	]);
	expect(rows[2]?.address).toBe("agent/r1/0003");
	expect(CallReading.summary({ records }, run)).toEqual({ calls: 3, tools: 0 });
	const only = CallReading.detail({ records }, run, 3);
	expect(only?.capture).toBe("exact");
	expect(only?.context.map((block) => block.text)).toEqual(["side call"]);
});

test("show prints a captured call labelled with its tools, markers, request parameters and retries; a stream call prints its words", () => {
	const { records, run } = runSeenByHook();
	const held = records.runs.get(run);
	if (!held) throw new Error("no run");
	const captured = CallReading.show({ records } as never, held, "0001").text;
	expect(captured).toContain("captured");
	expect(captured).toContain("retries 1 (");
	expect(captured).toContain("tools[0]  tools  json");
	expect(captured).not.toContain("tools[0]  system");
	expect(captured).toContain('"description": "counts words"');
	expect(captured).toContain("▲ cache_control");
	expect(captured).toContain('tool_choice {"type":"auto"}');
	expect(captured).toContain("effort high");
	expect(captured).toContain("top_p 0.9");
	expect(captured).not.toContain("not in the stream");
	const plain = CallReading.show({ records } as never, held, "0002").text;
	expect(plain).toContain(REQUEST_NOT_CAPTURED);
	expect(plain).toContain("capture stream");
	const hookOnly = CallReading.show({ records } as never, held, "0003").text;
	expect(hookOnly).toContain("capture exact");
});

test("a call whose request the hook caught no bytes of still reads as captured, without a request", () => {
	const folder = folderWith();
	const run = runWithModelCalls(folder.records, ["think"]);
	const lines = callLines(6, 1, NOW - 100, tagsOf("think"));
	writeFileSync(
		folder.file(6),
		`${lines.filter((line) => !line.includes('"request_body"')).join("\n")}\n`,
	);
	Calls.captured.readNow(folder.records, folder.intake);
	const detail = CallReading.detail({ records: folder.records }, run, 1);
	expect(detail?.capture).toBe("exact");
	expect(detail?.parameters.notInStream).toEqual([
		"tools",
		"tool_choice",
		"thinking or effort",
	]);
});

test("a captured call whose request has no tools says so, never that definitions were not captured; every row of a captured run is labelled", () => {
	const { records, run } = runSeenByHook();
	const held = records.runs.get(run);
	if (!held) throw new Error("no run");
	const only = CallReading.detail({ records }, run, 3);
	expect(only?.tools).toEqual({ from: "request", definitions: [] });
	const text = CallReading.show({ records } as never, held, "0003").text;
	expect(text).toContain("tools: none in the request");
	expect(text).not.toContain("definitions not captured");
	const list = CallReading.runPart({ records }, held).lines;
	const line = (number: string) =>
		list.find((each) => each.includes(`  ${number}  `));
	expect(line("0001")).toContain("capture exact");
	expect(line("0002")).toContain("capture stream");
	expect(line("0003")).toContain("capture exact");
});

test("a call of an outside run, read from the state, says `state`; a stream call with no capture at all says `stream`", () => {
	const { records } = folderWith();
	const run = runWithModelCalls(records, ["think"]);
	records.calls.add(run, {
		kind: "model",
		n: 2,
		node: "act",
		path: ["act"],
		step: 2,
		state: "ended",
		source: "state",
	});
	expect(CallReading.rows({ records }, run).map((row) => row.capture)).toEqual([
		"stream",
		"state",
	]);
	expect(CallReading.detail({ records }, run, 2)?.capture).toBe("state");
});
