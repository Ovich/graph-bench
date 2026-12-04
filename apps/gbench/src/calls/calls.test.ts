// calls (calls#D32): each language's recorded `events` capture folded into calls, tools and custom rows; a block's
// address; an outside run's calls read from its state.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ServerConnection } from "@graph-bench/langgraph";
import { Records } from "../records";
import { Calls } from ".";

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
	return { rows: Calls.rows(context, run), context, run, records };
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
		expect(Calls.summary(context, run)).toEqual({ calls: 2, tools: 1 });
	});

	test(`${language}: the research capture places four calls, two under research › think, and two custom rows at research`, () => {
		const { rows } = folded(language, "research");
		const models = rows.filter((row) => row.kind === "model");
		expect(models.map((row) => row.path.join(" › "))).toEqual([
			"plan",
			"research › think",
			"research › think",
			"write",
		]);
		const customs = rows.filter((row) => row.kind === "custom");
		expect(customs.map((row) => row.path)).toEqual([
			["research"],
			["research"],
		]);
	});
}

test("the second call's tool result is its block messages[2].content[0], merged from the tool message (D13)", () => {
	const { context, run, records } = folded("js", "agent");
	const held = records.runs.get(run);
	if (!held) throw new Error("no run");
	const detail = Calls.detail(context, run, 2);
	const block = detail?.context.find(
		(each) => each.address === "messages[2].content[0]",
	);
	expect(block?.type).toBe("tool_result");
	expect(block?.role).toBe("user");
	const answer = Calls.show(context, held, "0002:messages[2].content[0]");
	expect(answer.exit).toBe(0);
	expect(Calls.show(context, held, "0002:messages[9].content[0]").exit).toBe(2);
	expect(Calls.show(context, held, "0009").exit).toBe(2);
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
	expect(Calls.rows(context, run)[0]).toMatchObject({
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
	const [first, , second] = Calls.rows(context, run);
	expect(first?.sentAt).toBeDefined();
	expect(first?.state).toBe("ended");
	expect(first?.tookMs).toBeUndefined();
	expect(second?.sentAt).toBeUndefined();
	expect(second?.firstTokenMs).toBeUndefined();
	expect(records.calls.get(run, 2)?.endedMs).toBeUndefined();
});
