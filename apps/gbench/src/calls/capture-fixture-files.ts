// Capture files in the hook's format (`capture/FORMAT.md`) and the records around them, for the tests of intake, join and purge.
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";

export const NOW = Date.parse("2026-12-06T12:00:00Z");
export const clock = () => new Date(NOW);
export const b64 = (text: string | Uint8Array) =>
	Buffer.from(text).toString("base64");

export const SSE = [
	'event: message_start\ndata: {"type":"message_start","message":{"id":"m1","role":"assistant","content":[],"usage":{"input_tokens":7,"output_tokens":1}}}\n\n',
	'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n',
	'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"four"}}\n\n',
	'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":3}}\n\n',
	'event: message_stop\ndata: {"type":"message_stop"}\n\n',
].join("");

export type Tags = Partial<Record<string, string | number>>;

export function callLines(
	pid: number,
	n: number,
	at: number,
	tags: Tags,
	options: {
		retry?: number;
		done?: boolean;
		body?: Uint8Array;
		/** The request body as sent, `{"model":"m"}` when none. */
		request?: string;
		/** The response's `content-type`, the API's stream when none. */
		contentType?: string;
		/** The response's status, 200 when none. */
		status?: number;
	} = {},
): string[] {
	const id = `${pid}-${n}`;
	const lines: object[] = [
		{
			type: "start",
			t: at,
			pid,
			id,
			layer: "dispatcher",
			method: "POST",
			host: "127.0.0.1:2170",
			path: "/v1/messages",
			request_headers: { "x-api-key": "[redacted]" },
			retry: options.retry ?? 0,
			...tags,
		},
		{
			type: "request_body",
			t: at,
			pid,
			id,
			b64: b64(options.request ?? '{"model":"m"}'),
		},
		{
			type: "response",
			t: at + 5,
			pid,
			id,
			status: options.status ?? 200,
			response_headers: {
				"content-type": options.contentType ?? "text/event-stream",
			},
		},
		{ type: "chunk", t: at + 6, pid, id, b64: b64(options.body ?? SSE) },
	];
	if (options.done !== false) lines.push({ type: "done", t: at + 9, pid, id });
	return lines.map((line) => JSON.stringify(line));
}

export function folderWith() {
	const home = mkdtempSync(join(tmpdir(), "gbench-intake-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock });
	mkdirSync(records.project.captureFolder, { recursive: true });
	const intake = {
		folder: records.project.captureFolder,
		clock,
		isGone: () => false,
	};
	const file = (pid: number) =>
		join(records.project.captureFolder, `${pid}.jsonl`);
	return { records, intake, file, folder };
}

export const tagsOf = (node: string, extra: Tags = {}): Tags => ({
	run_id: "lg-run-1",
	thread_id: "t1",
	assistant_id: "asst-agent",
	node,
	checkpoint_ns: `${node}:task-${node}`,
	step: 1,
	...extra,
});

export function runWithModelCalls(records: Records, nodes: string[]) {
	const run = { graphId: "agent", name: "r1" };
	records.runs.create({
		...run,
		threadId: "t1",
		runId: "lg-run-1",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
		startedAt: clock().toISOString(),
	});
	for (const [index, node] of nodes.entries())
		records.calls.add(run, {
			kind: "model",
			n: index + 1,
			node,
			path: [node],
			step: 1,
			state: "ended",
			source: "live",
		});
	return run;
}
