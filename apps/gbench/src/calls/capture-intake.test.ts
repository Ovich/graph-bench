// The capture hook's files into the records, joined to the stream's calls, kept for the retention, purged
// (capture-hook#D6, #D7, #D14, #D23, #D24): from fixture files in the hook's format (`capture/FORMAT.md`).
import { expect, test } from "bun:test";
import {
	appendFileSync,
	mkdirSync,
	mkdtempSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { EXIT } from "@graph-bench/contracts";
import { purgeVerb } from "../instance/purge-verb";
import { Records } from "../records";
import { Calls } from ".";

const NOW = Date.parse("2026-12-06T12:00:00Z");
const clock = () => new Date(NOW);
const b64 = (text: string | Uint8Array) => Buffer.from(text).toString("base64");

const SSE = [
	'event: message_start\ndata: {"type":"message_start","message":{"id":"m1","role":"assistant","content":[],"usage":{"input_tokens":7,"output_tokens":1}}}\n\n',
	'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n',
	'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"four"}}\n\n',
	'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":3}}\n\n',
	'event: message_stop\ndata: {"type":"message_stop"}\n\n',
].join("");

type Tags = Partial<Record<string, string | number>>;

function callLines(
	pid: number,
	n: number,
	at: number,
	tags: Tags,
	options: { retry?: number; done?: boolean; body?: Uint8Array } = {},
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
		{ type: "request_body", t: at, pid, id, b64: b64('{"model":"m"}') },
		{
			type: "response",
			t: at + 5,
			pid,
			id,
			status: 200,
			response_headers: { "content-type": "text/event-stream" },
		},
		{ type: "chunk", t: at + 6, pid, id, b64: b64(options.body ?? SSE) },
	];
	if (options.done !== false) lines.push({ type: "done", t: at + 9, pid, id });
	return lines.map((line) => JSON.stringify(line));
}

function folderWith() {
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

const tagsOf = (node: string, extra: Tags = {}): Tags => ({
	run_id: "lg-run-1",
	thread_id: "t1",
	assistant_id: "asst-agent",
	node,
	checkpoint_ns: `${node}:task-${node}`,
	step: 1,
	...extra,
});

test("a file's complete call is kept with its bytes, tags and timing; the file read again adds nothing", () => {
	const { records, intake, file } = folderWith();
	writeFileSync(
		file(42),
		`${callLines(42, 1, NOW - 1000, tagsOf("think")).join("\n")}\n`,
	);
	expect(Calls.captured.readNow(records, intake)).toBe(1);
	expect(Calls.captured.readNow(records, intake)).toBe(0);
	const [call] = records.captured.ofRun("lg-run-1");
	expect(call).toMatchObject({
		node: "think",
		checkpointNs: "think:task-think",
		taskId: undefined,
		host: "127.0.0.1:2170",
		path: "/v1/messages",
		status: 200,
		retry: 0,
		pid: 42,
		orderInNode: 0,
	});
	expect(Buffer.from(call?.requestBody ?? []).toString()).toBe('{"model":"m"}');
	expect(Buffer.from(call?.responseBody ?? []).toString()).toBe(SSE);
	expect(call?.firstByteAt).toBe(new Date(NOW - 995).toISOString());
	expect(call?.doneAt).toBe(new Date(NOW - 991).toISOString());
});

test("a call still open waits for its done; the process's exit or its pid gone keeps it as incomplete", () => {
	const { records, intake, file } = folderWith();
	const open = callLines(7, 1, NOW - 500, tagsOf("think"), { done: false });
	writeFileSync(file(7), `${open.join("\n")}\n`);
	expect(Calls.captured.readNow(records, intake)).toBe(0);
	appendFileSync(
		file(7),
		`${JSON.stringify({ type: "done", t: NOW, pid: 7, id: "7-1" })}\n`,
	);
	expect(Calls.captured.readNow(records, intake)).toBe(1);

	const dead = callLines(8, 1, NOW - 400, tagsOf("think"), { done: false });
	writeFileSync(file(8), `${dead.join("\n")}\n{"type":"chunk","t":1,"pid":8`);
	expect(Calls.captured.readNow(records, intake)).toBe(0);
	expect(
		Calls.captured.readNow(records, { ...intake, isGone: (pid) => pid === 8 }),
	).toBe(1);
	const incomplete = records.captured
		.ofRun("lg-run-1")
		.find((c) => c.pid === 8);
	expect(incomplete?.error).toBe("incomplete");
	expect(incomplete?.doneAt).toBeUndefined();
	expect(Buffer.from(incomplete?.responseBody ?? []).toString()).toBe(SSE);
});

test("a call is numbered in its run, namespace and node by its start, whichever finished first", () => {
	const { records, intake, file } = folderWith();
	const second = callLines(9, 2, NOW - 100, tagsOf("think"));
	const first = callLines(9, 1, NOW - 300, tagsOf("think"));
	writeFileSync(file(9), `${[...second, ...first].join("\n")}\n`);
	Calls.captured.readNow(records, intake);
	expect(
		records.captured
			.ofRun("lg-run-1")
			.map((c) => [c.id.split("@")[0], c.orderInNode]),
	).toEqual([
		["9-1", 0],
		["9-2", 1],
	]);
});

function runWithModelCalls(records: Records, nodes: string[]) {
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

test("the join pairs by node and order, a retry joins its call, a captured call no stream call matches stands alone", () => {
	const { records, intake, file } = folderWith();
	const run = runWithModelCalls(records, ["think", "act", "think"]);
	writeFileSync(
		file(5),
		`${[
			...callLines(5, 1, NOW - 900, tagsOf("think")),
			...callLines(5, 2, NOW - 800, tagsOf("think"), { retry: 1 }),
			...callLines(5, 3, NOW - 700, tagsOf("act")),
			...callLines(5, 4, NOW - 600, tagsOf("think")),
			...callLines(5, 5, NOW - 500, tagsOf("elsewhere")),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(records, intake);
	const joined = Calls.captured.of(records, run);
	expect(
		joined.map((call) => [
			call.streamN,
			call.captured?.last.id.split("@")[0],
			call.captured?.attempts.length,
		]),
	).toEqual([
		[1, "5-2", 2],
		[2, "5-3", 1],
		[3, "5-4", 1],
		[undefined, "5-5", 1],
	]);
});

test("a stream call with no captured call is listed without one", () => {
	const { records } = folderWith();
	const run = runWithModelCalls(records, ["think"]);
	expect(Calls.captured.of(records, run)).toEqual([
		{ streamN: 1, captured: undefined },
	]);
});

test("a captured response is read as its message, plain, streamed or gzipped", async () => {
	const { records, intake, file } = folderWith();
	writeFileSync(
		file(3),
		`${callLines(3, 1, NOW - 50, tagsOf("think")).join("\n")}\n`,
	);
	Calls.captured.readNow(records, intake);
	const [call] = records.captured.ofRun("lg-run-1");
	if (!call) throw new Error("no call kept");
	const reply = await Calls.captured.replyOf(call);
	expect(reply.error).toBeUndefined();
	expect(reply.message).toMatchObject({
		content: [{ type: "text", text: "four" }],
		stop_reason: "end_turn",
	});
	expect(reply.usage).toMatchObject({ input_tokens: 7, output_tokens: 3 });

	const json = JSON.stringify({
		id: "m2",
		content: [{ type: "text", text: "hi" }],
		usage: { input_tokens: 1 },
	});
	const gzipped = await Calls.captured.replyOf({
		...call,
		responseBody: gzipSync(json),
		responseHeaders: {
			"content-encoding": "gzip",
			"content-type": "application/json",
		},
	});
	expect(gzipped.message).toMatchObject({ id: "m2" });
	const refused = await Calls.captured.replyOf({
		...call,
		responseBody: Buffer.from(
			'{"type":"error","error":{"type":"overloaded_error","message":"busy"}}',
		),
		responseHeaders: { "content-type": "application/json" },
	});
	expect(refused.error).toEqual({ type: "overloaded_error", message: "busy" });
});

test("retention at the start deletes what is older than the folder's days, and what is read later is held to it", () => {
	const { records, intake, file } = folderWith();
	const old = NOW - 8 * 86_400_000;
	writeFileSync(
		file(11),
		`${[
			...callLines(11, 1, old, tagsOf("think")),
			...callLines(11, 2, NOW - 1000, tagsOf("think")),
		].join("\n")}\n`,
	);
	expect(
		Calls.captured.readNow(records, {
			...intake,
			clock: () => new Date(old + 86_400_000),
		}),
	).toBe(2);
	const intakeStarted = Calls.captured.startIntake(records, intake);
	intakeStarted.stop();
	expect(
		records.captured.ofRun("lg-run-1").map((c) => c.id.split("@")[0]),
	).toEqual(["11-2"]);

	writeFileSync(join(intake.folder, "retention-days"), "1\n");
	writeFileSync(
		file(12),
		`${callLines(12, 1, NOW - 2 * 86_400_000, tagsOf("think")).join("\n")}\n`,
	);
	expect(Calls.captured.readNow(records, intake)).toBe(0);
	Calls.captured.startIntake(records, intake).stop();
	writeFileSync(join(intake.folder, "retention-days"), "0\n");
	Calls.captured.startIntake(records, intake).stop();
	expect(records.captured.count()).toBe(0);
});

function purgeRequest(
	args: string[],
	flags: Record<string, string | boolean> = {},
) {
	return { verb: "purge" as const, args, flags, folder: "" };
}

test("purge: every graph's, one graph's, everything; what a purge removed does not come back from the files", async () => {
	const { records, intake, file, folder } = folderWith();
	const context = { folder, clock, authHeader: undefined, records };
	runWithModelCalls(records, ["think"]);
	records.graphs.upsert({
		graphId: "agent",
		url: "http://127.0.0.1:2170",
		language: "js",
		state: "up",
	});
	writeFileSync(
		file(21),
		`${[
			...callLines(21, 1, NOW - 300, tagsOf("think")),
			...callLines(
				21,
				2,
				NOW - 200,
				tagsOf("think", { run_id: "other-run", assistant_id: "asst-other" }),
			),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(records, intake);
	expect(records.captured.count()).toBe(2);

	const one = await purgeVerb(context, purgeRequest(["agent"]));
	expect(one.exit).toBe(EXIT.done);
	expect(one.text).toContain("purged 1 captured call of agent");
	expect(records.captured.count()).toBe(1);
	const unknown = await purgeVerb(context, purgeRequest(["nope"]));
	expect(unknown.exit).toBe(EXIT.refused);
	const both = await purgeVerb(context, purgeRequest(["agent"], { all: true }));
	expect(both.exit).toBe(EXIT.refused);

	const everyGraph = await purgeVerb(context, purgeRequest([]));
	expect(everyGraph.text).toContain("purged 1 captured call (every graph's)");
	expect(records.captured.count()).toBe(0);
	utimesSync(file(21), new Date(), new Date());
	expect(Calls.captured.readNow(records, intake)).toBe(0);

	writeFileSync(
		file(22),
		`${callLines(22, 1, NOW - 100, tagsOf("think")).join("\n")}\n`,
	);
	Calls.captured.readNow(records, intake);
	const all = await purgeVerb(context, purgeRequest([], { all: true }));
	expect(all.text).toContain("1 run, 1 captured call");
	expect(records.runs.countOf("agent")).toBe(0);
	expect(records.captured.count()).toBe(0);
	expect(records.graphs.get("agent")).toBeDefined();
});
