// A records store the size and shape of the field project's (field-019#D19), as dev:field's snapshot measured it on 2026-12-10:
// about 133 MB, 191 runs, 6.3k calls, 6.6k checkpoint states, each run row carrying its final state (50 to 110 kB of
// JSON) and its input; built in a temp folder through the records' own writer. Never shipped: the slow answer-times test and
// a hand measure read it.
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../../apps/gbench/src/records";

const FIELD_SIZED_RUNS = 191;
/**
 * The field project's newest 20 runs (the ones the page polls) have 4 to 64 calls; its older 171 run longer, 34 on average,
 * about 6.3k calls in all.
 */
const NEWEST_RUNS_POLLED = 20;
const callsOfRun = (index: number): number =>
	index >= FIELD_SIZED_RUNS - NEWEST_RUNS_POLLED
		? 4 + ((index * 13) % 61)
		: 20 + ((index * 7) % 29);
/** A run row's final state, as the field project's agent runs left it: 46 to 113 kB of JSON. */
const RUN_VALUES_SIZE_LEAST = 46_000;
const RUN_VALUES_SIZE_SPREAD = 67_000;
const CHECKPOINTS_PER_RUN = 34;
/** One call's request context as the stream recorded it, and as the capture hook kept the request it sent. */
const CONTEXT_MESSAGES = 8;
const CONTEXT_TEXT_SIZE = 600;
const CAPTURED_MESSAGES = 6;
const CAPTURED_TEXT_SIZE = 1_200;
const CHANNEL_TEXT_SIZE = 1_000;
const GRAPH_ID = "agent";
const MODEL = "claude-sonnet-5-5";

const START = Date.parse("2026-11-01T00:00:00Z");
const clock = () => new Date(START);

/** Text that differs per seed, so no two blobs or contexts are the same bytes. */
function textOf(seed: number, size: number): string {
	const word = `w${seed.toString(36)}`;
	return `${word} `.repeat(Math.ceil(size / (word.length + 1))).slice(0, size);
}

interface FieldSizedStore {
	home: string;
	folder: string;
	records: Records;
}

function buildFieldSizedStore(): FieldSizedStore {
	const home = mkdtempSync(join(tmpdir(), "gbench-field-sized-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock });
	records.graphs.upsert({
		graphId: GRAPH_ID,
		url: "http://127.0.0.1:2170",
		language: "python",
		state: "up",
	});
	for (let index = 0; index < FIELD_SIZED_RUNS; index++) {
		const run = { graphId: GRAPH_ID, name: `r${index + 1}` };
		const startedAt = new Date(START + index * 60_000).toISOString();
		const endedAt = new Date(START + index * 60_000 + 50_000).toISOString();
		records.runs.create({
			...run,
			threadId: `thread-${index}`,
			runId: `run-${index}`,
			startedBy: "bench",
			byBench: true,
			worktree: "",
			commit: "",
			status: "success",
			startedAt,
			endedAt,
			lastEventId: `${index}-9999`,
			input: { messages: [{ role: "user", content: `question ${index}` }] },
			values: {
				messages: textOf(
					index,
					RUN_VALUES_SIZE_LEAST + ((index * 7_919) % RUN_VALUES_SIZE_SPREAD),
				),
			},
		});
		fillRun(records, run, index, startedAt);
	}
	return { home, folder, records };
}

const encoder = new TextEncoder();

const sseOf = (event: string, data: unknown): string =>
	`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

/** The call as the capture hook kept it: the request sent and the answer as a server-sent event stream. */
function capturedCallOf(
	run: { graphId: string; name: string },
	seed: number,
	n: number,
	startedAt: string,
) {
	const request = {
		model: MODEL,
		max_tokens: 4096,
		messages: Array.from({ length: CAPTURED_MESSAGES }, (_, at) => ({
			role: at % 2 ? "assistant" : "user",
			content: [
				{ type: "text", text: textOf(seed * 100 + at, CAPTURED_TEXT_SIZE) },
			],
		})),
	};
	const answer = [
		sseOf("message_start", {
			type: "message_start",
			message: {
				id: `msg_${seed}`,
				role: "assistant",
				model: MODEL,
				content: [],
				usage: { input_tokens: 5_000, output_tokens: 1 },
			},
		}),
		sseOf("content_block_start", {
			type: "content_block_start",
			index: 0,
			content_block: { type: "text", text: "" },
		}),
		...Array.from({ length: 20 }, (_, at) =>
			sseOf("content_block_delta", {
				type: "content_block_delta",
				index: 0,
				delta: { type: "text_delta", text: textOf(seed + at, 20) },
			}),
		),
		sseOf("content_block_stop", { type: "content_block_stop", index: 0 }),
		sseOf("message_delta", {
			type: "message_delta",
			delta: { stop_reason: "end_turn" },
			usage: { output_tokens: 300 },
		}),
		sseOf("message_stop", { type: "message_stop" }),
	].join("");
	return {
		id: `1-${seed}@${seed}`,
		runId: `run-${run.name.slice(1)}`,
		node: n % 2 ? "plan" : "act",
		checkpointNs: n % 2 ? "plan:a" : "act:b",
		step: n,
		host: "api.anthropic.com",
		path: "/v1/messages",
		status: 200,
		requestHeaders: { "content-type": "application/json" },
		requestBody: encoder.encode(JSON.stringify(request)),
		responseHeaders: { "content-type": "text/event-stream" },
		responseBody: encoder.encode(answer),
		startedAt,
		doneAt: startedAt,
		retry: 0,
		pid: 1,
	};
}

function fillRun(
	records: Records,
	run: { graphId: string; name: string },
	index: number,
	startedAt: string,
) {
	for (let n = 1; n <= callsOfRun(index); n++) {
		const seed = index * 1_000 + n;
		records.calls.add(run, {
			kind: "model",
			n,
			lcRunId: `lc-${seed}`,
			node: n % 2 ? "plan" : "act",
			path: [n % 2 ? "plan" : "act"],
			step: n,
			model: MODEL,
			provider: "anthropic",
			params: { model: MODEL, maxTokens: 4096 },
			context: Array.from({ length: CONTEXT_MESSAGES }, (_, at) => ({
				role: at % 2 ? "assistant" : "user",
				parts: [
					{ type: "text", text: textOf(seed * 100 + at, CONTEXT_TEXT_SIZE) },
				],
			})),
			response: {
				role: "assistant",
				parts: [
					{ type: "text", text: textOf(seed, 400) },
					...(n % 3 === 0
						? [
								{
									type: "tool_use",
									id: `tool-${seed}`,
									name: "search",
									input: { query: textOf(seed, 40) },
								},
							]
						: []),
				],
				stopReason: n % 3 === 0 ? "tool_use" : "end_turn",
				streamed: true,
			},
			usage: {
				input_tokens: 5_000,
				output_tokens: 300,
				input_token_details: { cache_read: 4_000, cache_creation: 500 },
			},
			sentMs: n * 2_000,
			firstContentMs: n * 2_000 + 400,
			endedMs: n * 2_000 + 1_500,
			state: "ended",
			source: "live",
		});
		records.captured.add(capturedCallOf(run, seed, n, startedAt));
		if (n % 3 === 0)
			records.calls.add(run, {
				kind: "tool",
				lcRunId: `lc-tool-${seed}`,
				node: "tools",
				path: ["agent", "tools"],
				step: n,
				state: "ended",
				source: "live",
			});
	}
	for (let at = 0; at < CHECKPOINTS_PER_RUN; at++) {
		const seed = index * 1_000 + at;
		records.state.addCheckpoint(run, {
			namespace: "",
			checkpointId: `cp-${seed}`,
			parentId: at ? `cp-${seed - 1}` : undefined,
			step: at,
			source: "loop",
			next: ["plan"],
			values: {
				messages: textOf(seed, CHANNEL_TEXT_SIZE),
				notes: textOf(seed + 500, CHANNEL_TEXT_SIZE),
			},
			createdAt: startedAt,
		});
	}
}

/** Run as a script it prints `{ home, folder }` of the store it built, for a caller that reads it (the slow answer-times test). */
if (import.meta.main) {
	const { home, folder, records } = buildFieldSizedStore();
	records.close();
	console.log(JSON.stringify({ home, folder }));
}
