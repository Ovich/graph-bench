// Graph runs of any size: runs of twenty model calls on one agent graph, and one very long run, each call in the
// stream's records and, byte for byte, in the capture hook's. A run's messages grow call by call, as a chat's do.
import type { Records } from "../../apps/gbench/src/records";
import {
	type Message,
	replyOf,
	requestOf,
	textOf,
	usageOf,
} from "./realistic-bodies";

const CALLS_PER_RUN = 20;
const NODES = ["plan", "research", "write"];
/** The most messages a request carries: an agent trims its history. */
const HISTORY_MOST = 60;
const GRAPH = "scale_agent";

const sseOf = (seed: number): string => {
	const usage = usageOf(seed);
	const events: object[] = [
		{
			type: "message_start",
			message: {
				id: `msg_${seed}`,
				role: "assistant",
				model: "claude-haiku-4-5",
				content: [],
				usage,
			},
		},
		...replyOf(seed).flatMap((block, index) => [
			{
				type: "content_block_start",
				index,
				content_block: "text" in block ? { type: "text", text: "" } : block,
			},
			{
				type: "content_block_delta",
				index,
				delta:
					"text" in block
						? { type: "text_delta", text: block.text }
						: {
								type: "input_json_delta",
								partial_json: JSON.stringify(block.input),
							},
			},
			{ type: "content_block_stop", index },
		]),
		{
			type: "message_delta",
			delta: { stop_reason: "end_turn" },
			usage: { output_tokens: usage.output_tokens },
		},
		{ type: "message_stop" },
	];
	return events
		.map(
			(event) =>
				`event: ${(event as { type: string }).type}\ndata: ${JSON.stringify(event)}\n\n`,
		)
		.join("");
};

function writeRun(
	records: Records,
	name: string,
	calls: number,
	seedFrom: number,
	startedMs: number,
): void {
	const run = { graphId: GRAPH, name };
	const runId = `scale-${name}`;
	records.runs.create({
		...run,
		threadId: `scale-thread-${name}`,
		runId,
		startedBy: "graph-bench",
		byBench: true,
		input: { question: textOf(seedFrom, 400) },
		worktree: "",
		commit: "",
		status: "success",
		startedAt: new Date(startedMs).toISOString(),
	});
	const head = requestOf(seedFrom);
	const messages: Message[] = [];
	for (let call = 1; call <= calls; call++) {
		const seed = seedFrom + call;
		const node = NODES[Math.floor((call - 1) / 4) % NODES.length] ?? "plan";
		const taskId = `${runId}-t${call}`;
		const at = startedMs + call * 2_000;
		messages.push({
			role: call % 2 ? "user" : "assistant",
			content: [{ type: "text", text: textOf(seed, 700 + (seed % 2_000)) }],
		});
		const sent = messages.slice(-HISTORY_MOST);
		const request = { ...head, messages: sent };
		records.tasks.add(run, {
			namespace: "",
			node,
			taskId,
			step: call,
			startedAt: new Date(at).toISOString(),
		});
		records.state.addTaskInput(run, {
			taskId,
			namespace: "",
			node,
			step: call,
			input: { messages: sent },
		});
		records.state.setTaskResult(run, {
			taskId,
			namespace: "",
			node,
			step: call,
			result: { messages: [sent.at(-1)] },
		});
		records.state.addCheckpoint(run, {
			namespace: "",
			checkpointId: `${runId}-cp${call}`,
			...(call > 1 ? { parentId: `${runId}-cp${call - 1}` } : {}),
			step: call,
			source: "loop",
			next: [node],
			values: { messages: sent },
			createdAt: new Date(at).toISOString(),
		});
		records.calls.add(run, {
			kind: "model",
			n: call,
			lcRunId: `${runId}-c${call}`,
			node,
			path: [node],
			step: call,
			model: "claude-haiku-4-5",
			provider: "anthropic",
			params: { model: "claude-haiku-4-5", max_tokens: 2048 },
			context: [
				{ role: "system", parts: head.system },
				...sent.map((each) => ({ role: each.role, parts: each.content })),
			],
			response: {
				role: "assistant",
				parts: replyOf(seed),
				stopReason: "end_turn",
			},
			usage: {
				input_tokens: 4_600 + (seed % 700),
				output_tokens: 90 + (seed % 400),
				total_tokens: 4_690,
				input_token_details: {
					cache_read: call === 1 ? 0 : 3_800,
					cache_creation: call === 1 ? 3_800 : 0,
				},
			},
			sentMs: at,
			firstContentMs: at + 600,
			lastChunkMs: at + 1_500,
			endedMs: at + 1_600,
			state: "ended",
			source: "live",
		});
		records.captured.add({
			id: `1-${seed}@${at}`,
			runId,
			threadId: `scale-thread-${name}`,
			assistantId: GRAPH,
			node,
			checkpointNs: `${node}:${taskId}`,
			taskId,
			step: call,
			host: "api.anthropic.com",
			path: "/v1/messages",
			status: 200,
			requestHeaders: { "content-type": "application/json" },
			requestBody: Buffer.from(
				JSON.stringify({ ...request, stream: true }),
				"utf8",
			),
			responseHeaders: { "content-type": "text/event-stream" },
			responseBody: Buffer.from(sseOf(seed), "utf8"),
			startedAt: new Date(at).toISOString(),
			firstByteAt: new Date(at + 600).toISOString(),
			doneAt: new Date(at + 1_600).toISOString(),
			retry: 0,
			pid: 1,
		});
	}
	records.runs.update(run, {
		endedAt: new Date(startedMs + (calls + 1) * 2_000).toISOString(),
		values: { messages: messages.slice(-HISTORY_MOST) },
	});
}

/** `calls` model calls: a twentieth of them, 200 at least, in one long run `long`; the rest in runs of twenty. */
export function writeScaleRuns(
	records: Records,
	server: string,
	calls: number,
): { runs: number; long: number } {
	const long = Math.max(200, Math.floor(calls / 20));
	const runs = Math.ceil((calls - long) / CALLS_PER_RUN);
	const from = Date.now() - (runs + 2) * 60_000;
	writeRun(records, "long", long, 10_000_000, from);
	for (let run = 1; run <= runs; run++)
		writeRun(
			records,
			`r${run}`,
			CALLS_PER_RUN,
			run * 1_000,
			from + run * 60_000,
		);
	records.graphs.upsert({
		graphId: GRAPH,
		url: server,
		language: "python",
		state: "cant-reach",
	});
	return { runs: runs + 1, long };
}
