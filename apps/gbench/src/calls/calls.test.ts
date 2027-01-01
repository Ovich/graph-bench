// calls (calls#D32): each language's recorded `events` capture folded into calls, tools and custom rows; a block's
// address; an outside run's calls read from its state.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ServerConnection } from "@graph-bench/langgraph";
import { Records } from "../records";
import { Calls } from ".";
import { CallReading } from "./reading";

const clock = () => new Date("2026-12-04T10:00:00Z");

function recordsWith(graphId: string) {
	const home = mkdtempSync(join(tmpdir(), "gbench-calls-fold-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock });
	const run = { graphId, name: "r1" };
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

type CapturedPart = {
	run: string;
	t: number;
	event: string;
	namespace: string[];
	data: unknown;
};

function folded(language: "js" | "py", graph: "agent" | "research") {
	const graphId = `${graph}_${language}`;
	const { records, run, context } = recordsWith(graphId);
	const fold = Calls.follow(context, run);
	const parts = readFileSync(
		join(import.meta.dir, "captures", `${language}.capture.jsonl`),
		"utf8",
	)
		.trim()
		.split("\n")
		.map((line) => JSON.parse(line) as CapturedPart)
		.filter((part) => part.run === graphId);
	for (const part of parts) fold.part(part, clock().getTime() + part.t);
	fold.end({ status: "success" });
	return { rows: CallReading.rows(context, run), context, run, records };
}

for (const language of ["js", "py"] as const) {
	test(`${language}: the agent's capture folds into two model calls around one tool, in run order`, () => {
		const { rows, context, run } = folded(language, "agent");
		expect(rows.map((row) => [row.kind, row.n, row.state])).toEqual([
			["model", 1, "ended"],
			["tool", undefined, "ended"],
			["model", 2, "ended"],
		]);
		expect(rows[0]?.tags).toEqual(["tool_use word_count"]);
		expect(rows[1]?.name).toBe("word_count");
		expect(rows[0]?.inputTokens).toBeGreaterThan(0);
		expect(CallReading.summary(context, run)).toEqual({ calls: 2, tools: 1 });
	});

	test(`${language}: the research capture places four calls, two under research › think, and its two custom events at research, folded when consecutive (large-state#D6)`, () => {
		const { rows } = folded(language, "research");
		const models = rows.filter((row) => row.kind === "model");
		expect(models.map((row) => row.path.join(" › "))).toEqual([
			"plan",
			"research › think",
			"research › think",
			"write",
		]);
		const customs = rows.filter((row) => row.kind === "custom");
		expect(customs.every((row) => row.path.join() === "research")).toBe(true);
		expect(customs.reduce((sum, row) => sum + (row.events ?? 1), 0)).toBe(2);
	});
}

test("the second call's tool result is its block messages[2].content[0], merged from the tool message (D13)", () => {
	const { context, run, records } = folded("js", "agent");
	const held = records.runs.get(run);
	if (!held) throw new Error("no run");
	const detail = CallReading.detail(context, run, 2);
	const block = detail?.context.find(
		(each) => each.address === "messages[2].content[0]",
	);
	expect(block?.type).toBe("tool_result");
	expect(block?.role).toBe("user");
	const answer = CallReading.show(context, held, "0002:messages[2].content[0]");
	expect(answer.exit).toBe(0);
	expect(
		CallReading.show(context, held, "0002:messages[9].content[0]").exit,
	).toBe(2);
	expect(CallReading.show(context, held, "0009").exit).toBe(2);
});

test("a call still answering when its run fails takes the run's error (D17)", () => {
	const { records, run, context } = recordsWith("agent_js");
	const fold = Calls.follow(context, run);
	const start = readFileSync(
		join(import.meta.dir, "captures", "js.capture.jsonl"),
		"utf8",
	)
		.split("\n")
		.map((line) => (line ? (JSON.parse(line) as CapturedPart) : undefined))
		.find((part) => {
			const data = part?.data as { event?: string } | undefined;
			return data?.event === "on_chat_model_start";
		});
	if (!start) throw new Error("no start in the capture");
	fold.part(start, clock().getTime());
	fold.end({ status: "error", error: "BadRequestError: 400" });
	expect(records.calls.get(run, 1)).toMatchObject({
		state: "failed",
		error: "BadRequestError: 400",
	});
});

test("an outside run's calls come from the AI messages first present in its own checkpoints (D18)", async () => {
	const { records, run, context } = recordsWith("agent_py");
	const ai = (id: string, model: string) => ({
		type: "ai",
		id,
		content: "the answer",
		response_metadata: { model_name: model, stop_reason: "end_turn" },
		usage_metadata: { input_tokens: 25, output_tokens: 6 },
	});
	const earlier = ai("earlier", "old");
	const checkpoints = [
		{ run: "before", next: ["call_model"], messages: [earlier] },
		{ run: "run-1", next: ["call_model"], messages: [earlier] },
		{
			run: "run-1",
			next: [],
			messages: [earlier, ai("a1", "claude-haiku-5-5")],
		},
	];
	const history = checkpoints
		.map((checkpoint, at) => ({
			values: { messages: checkpoint.messages },
			next: checkpoint.next,
			tasks: [],
			checkpoint: {
				thread_id: "t1",
				checkpoint_ns: "",
				checkpoint_id: `c${at}`,
			},
			metadata: { run_id: checkpoint.run, step: at },
			created_at: clock().toISOString(),
		}))
		.reverse();
	const server = {
		url: "http://stand-in.invalid",
		headers: {},
	} as unknown as ServerConnection;
	const realFetch = globalThis.fetch;
	globalThis.fetch = (async () =>
		Response.json(history)) as unknown as typeof fetch;
	try {
		await Calls.fromState(context, run, server);
	} finally {
		globalThis.fetch = realFetch;
	}
	expect(records.calls.of(run)).toHaveLength(1);
	expect(CallReading.rows(context, run)[0]).toMatchObject({
		n: 1,
		node: "call_model",
		model: "claude-haiku-5-5",
		inputTokens: 25,
		source: "state",
	});
});

test("parts replayed after a rejoin set no time: a live start keeps its sent, its replayed end shows no took (D3, T14)", () => {
	const { records, run, context } = recordsWith("agent_js");
	const fold = Calls.follow(context, run);
	const parts = readFileSync(
		join(import.meta.dir, "captures", "js.capture.jsonl"),
		"utf8",
	)
		.trim()
		.split("\n")
		.map((line) => JSON.parse(line) as CapturedPart)
		.filter((part) => part.run === "agent_js");
	const firstEnd = parts.findIndex(
		(part) =>
			(part.data as { event?: string } | undefined)?.event ===
			"on_chat_model_end",
	);
	parts.forEach((part, at) => {
		fold.part(part, at < firstEnd ? clock().getTime() + part.t : null);
	});
	const [first, , second] = CallReading.rows(context, run);
	expect(first?.sentAt).toBeDefined();
	expect(first?.state).toBe("ended");
	expect(first?.tookMs).toBeUndefined();
	expect(second?.sentAt).toBeUndefined();
	expect(second?.firstTokenMs).toBeUndefined();
	expect(records.calls.get(run, 2)?.endedMs).toBeUndefined();
	// c1-F12: a replayed end is not a call read from state
	const held = records.runs.get(run);
	if (!held) throw new Error("no run");
	expect(CallReading.runPart(context, held).lines.join(" ")).not.toContain(
		"read from its state",
	);
});

test("a bench run closed while the bench was down: its streamed call completed from state, the rest added, the line said (D35)", async () => {
	const { records, run, context } = recordsWith("research_js");
	const fold = Calls.follow(context, run);
	const parts = readFileSync(
		join(import.meta.dir, "captures", "js.capture.jsonl"),
		"utf8",
	)
		.trim()
		.split("\n")
		.map((line) => JSON.parse(line) as CapturedPart)
		.filter((part) => part.run === "research_js");
	const eventOf = (part: CapturedPart) =>
		part.data as {
			event?: string;
			data?: { chunk?: { id?: string } };
		};
	const firstChunk = parts.findIndex(
		(part) =>
			eventOf(part).event === "on_chat_model_stream" &&
			typeof eventOf(part).data?.chunk?.id === "string",
	);
	const messageId = eventOf(parts[firstChunk] as CapturedPart).data?.chunk
		?.id as string;
	for (const part of parts.slice(0, firstChunk + 1))
		fold.part(part, clock().getTime() + part.t);
	fold.end({ status: "success" });
	expect(records.calls.get(run, 1)?.state).toBe("failed");

	const ai = (id: string) => ({
		type: "ai",
		id,
		content: "the answer",
		response_metadata: {
			model_name: "claude-haiku-5-5",
			stop_reason: "end_turn",
		},
		usage_metadata: { input_tokens: 19, output_tokens: 6 },
	});
	const history = [
		{ next: ["plan"], messages: [] },
		{
			next: [],
			messages: [ai(messageId), ai("msg_2"), ai("msg_3"), ai("msg_4")],
		},
	]
		.map((checkpoint, at) => ({
			values: { messages: checkpoint.messages },
			next: checkpoint.next,
			tasks: [],
			checkpoint: {
				thread_id: "t1",
				checkpoint_ns: "",
				checkpoint_id: `c${at}`,
			},
			metadata: { run_id: "run-1", step: at },
			created_at: clock().toISOString(),
		}))
		.reverse();
	const realFetch = globalThis.fetch;
	globalThis.fetch = (async () =>
		Response.json(history)) as unknown as typeof fetch;
	try {
		await Calls.fromState(context, run, {
			url: "http://stand-in.invalid",
			headers: {},
		} as unknown as ServerConnection);
	} finally {
		globalThis.fetch = realFetch;
	}
	const rows = CallReading.rows(context, run).filter(
		(row) => row.kind === "model",
	);
	expect(rows.map((row) => [row.number, row.source, row.state])).toEqual([
		["0001", "live", "ended"],
		["0002", "state", "ended"],
		["0003", "state", "ended"],
		["0004", "state", "ended"],
	]);
	expect(rows[0]?.sentAt).toBeDefined();
	expect(rows[0]?.tookMs).toBeUndefined();
	expect(rows[0]?.outputTokens).toBe(6);
	const held = records.runs.get(run);
	if (!held) throw new Error("no run");
	expect(CallReading.runPart(context, held).lines).toContain(
		"calls read from its state: the bench was down while it ran",
	);
	expect(CallReading.readFromState(context, held)).toEqual({ after: null });
});

test("a Python call is matched to its state message by the id chat-events gives at its start (D35, c1-F13)", () => {
	const { records, run } = folded("py", "agent");
	const params = records.calls.get(run, 1)?.params as {
		stateMessageIds?: string[];
	};
	const ended = records.calls.get(run, 1)?.response as { messageId?: string };
	expect(params.stateMessageIds).toContain(ended.messageId);
});

test("an outside run still running reads its calls as pending, read when it ends (D18, V4-21)", () => {
	const running = { byBench: false, status: "running" };
	expect(CallReading.from(running)).toBe("pending");
	expect(CallReading.from({ ...running, status: "success" })).toBe("state");
});

for (const language of ["js", "py"] as const) {
	test(`${language}: a call names its task from the namespace of its stream event, with no hook (findings#2.4)`, () => {
		const { rows, context, run, records } = folded(language, "research");
		const models = rows.filter((row) => row.kind === "model");
		const held = records.runs.get(run);
		expect(models.length).toBeGreaterThan(0);
		if (!held) throw new Error("no run");
		for (const row of models) {
			const detail = CallReading.detail(context, run, Number(row.number));
			expect(detail?.row.taskId).toMatch(/^[0-9a-f-]{8,}$/);
			// `show` says it too, once
			const text = CallReading.show(context, held, String(row.number)).text;
			expect(text.match(/task [0-9a-f-]{8,}/g)).toHaveLength(1);
		}
	});
}
