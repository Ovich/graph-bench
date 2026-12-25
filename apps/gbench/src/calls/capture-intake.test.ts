// The capture hook's files into the records, joined to the stream's calls, kept for the retention
// (capture-hook#D6, #D7, #D14, #D23, #D24): from fixture files in the hook's format (`capture/FORMAT.md`).
import { expect, test } from "bun:test";
import { appendFileSync, existsSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { Calls } from ".";
import {
	callLines,
	folderWith,
	NOW,
	runWithModelCalls,
	SSE,
	tagsOf,
} from "./capture-fixture-files";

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

test("a graph's definition an app wrote is kept from when it was drawn", () => {
	const { records, intake, file } = folderWith();
	const drawn = (id: string) => ({ nodes: [{ id }], edges: [] });
	writeFileSync(
		file(43),
		`${JSON.stringify({ type: "graph_structure", t: NOW, pid: 43, graph: "outer", xray: drawn("in:think"), flat: drawn("in") })}\n`,
	);
	Calls.captured.readNow(records, intake);
	expect(records.structures.at("outer", { xray: true })).toEqual({
		...drawn("in:think"),
		since: new Date(NOW).toISOString(),
	});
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

// V3-17: an app run's second call was read open, its process then ended (its done and exit written past the read); asked
// after the read, the process's end closed the call as incomplete, its done never read again.
test("V3-17: a process that ends after its file was read keeps the call it finished, never one cut as incomplete", () => {
	const { records, intake, file } = folderWith();
	const [start, body, ...rest] = callLines(
		11,
		1,
		NOW - 500,
		tagsOf("read_note"),
	);
	writeFileSync(file(11), `${start}\n${body}\n`);
	const endsBetweenReadAndCheck = (pid: number) => {
		if (pid !== 11) return false;
		appendFileSync(
			file(11),
			`${rest.join("\n")}\n${JSON.stringify({ type: "status", phase: "exit", t: NOW, pid: 11 })}\n`,
		);
		return true;
	};
	Calls.captured.readNow(records, {
		...intake,
		isGone: endsBetweenReadAndCheck,
	});
	Calls.captured.readNow(records, { ...intake, isGone: () => true });
	const [call] = records.captured.ofRun("lg-run-1");
	expect(call?.error).toBeUndefined();
	expect(call?.status).toBe(200);
	expect(call?.doneAt).toBe(new Date(NOW - 491).toISOString());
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

test("a captured JSON body, no stream, is read as the same message and shown not streamed, with no first token", () => {
	const { records, intake, file } = folderWith();
	const run = runWithModelCalls(records, []);
	const message = {
		id: "m3",
		role: "assistant",
		content: [{ type: "text", text: "whole" }],
		stop_reason: "end_turn",
		usage: { input_tokens: 7, output_tokens: 3 },
	};
	writeFileSync(
		file(21),
		`${[
			...callLines(21, 1, NOW - 900, tagsOf("think"), {
				body: Buffer.from(JSON.stringify(message)),
				contentType: "application/json",
			}),
			...callLines(21, 2, NOW - 500, tagsOf("think")),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(records, intake);
	const [plain, streamed] = Calls.rows({ records }, run);
	expect(plain).toMatchObject({ capture: "exact", streamed: false });
	expect(plain?.firstTokenMs).toBeUndefined();
	expect(streamed).toMatchObject({ capture: "exact", streamed: true });
	expect(streamed?.firstTokenMs).toBe(5);
	const detail = Calls.detail({ records }, run, 1);
	expect(detail?.response.map((block) => block.text)).toEqual(["whole"]);
	expect(detail?.stopReason).toBe("end_turn");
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

test("the join pairs by message id first: a node's extra captured call before its model call stays hook-only", () => {
	const { records, intake, file } = folderWith();
	const run = runWithModelCalls(records, ["think"]);
	const streamCall = records.calls.of(run)[0];
	if (!streamCall) throw new Error("no stream call");
	records.calls.update(run, streamCall.seq, {
		response: { messageId: "msg_real" },
	});
	const withId = (id: string) =>
		Buffer.from(SSE.replace('"id":"m1"', `"id":"${id}"`));
	writeFileSync(
		file(6),
		`${[
			...callLines(6, 1, NOW - 900, tagsOf("think"), {
				body: withId("msg_ping"),
			}),
			...callLines(6, 2, NOW - 800, tagsOf("think"), {
				body: withId("msg_real"),
			}),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(records, intake);
	expect(
		Calls.captured
			.of(records, run)
			.map((call) => [call.streamN, call.captured?.last.id.split("@")[0]]),
	).toEqual([
		[1, "6-2"],
		[undefined, "6-1"],
	]);
});

test("retention at the start also deletes the capture files wholly past it, those of a process gone; a purge names the rest", () => {
	const { records, intake, file } = folderWith();
	const old = new Date(NOW - 9 * 86_400_000);
	writeFileSync(
		file(31),
		`${callLines(31, 1, old.getTime(), tagsOf("think")).join("\n")}\n`,
	);
	utimesSync(file(31), old, old);
	writeFileSync(
		file(32),
		`${callLines(32, 1, NOW - 500, tagsOf("think")).join("\n")}\n`,
	);
	Calls.captured.startIntake(records, { ...intake, isGone: () => true }).stop();
	expect(existsSync(file(31))).toBe(false);
	expect(existsSync(file(32))).toBe(true);
	expect(records.captured.count()).toBe(1);
});

test("T59b: a live hook past midnight: retention deletes its past days whole, today's file stays and is still read", () => {
	const { records, intake } = folderWith();
	const dayFile = (day: number) =>
		join(
			intake.folder,
			`33.${new Date(NOW - day * 86_400_000).toISOString().slice(0, 10)}.jsonl`,
		);
	const load = `${JSON.stringify({ t: NOW, pid: 33, type: "status", phase: "load", cwd: "/p" })}\n`;
	const old = new Date(NOW - 9 * 86_400_000);
	writeFileSync(
		dayFile(9),
		`${load}${callLines(33, 1, old.getTime(), tagsOf("think")).join("\n")}\n`,
	);
	utimesSync(dayFile(9), old, old);
	writeFileSync(dayFile(0), load);
	// the process still runs: its past day goes, the file it appends to never
	Calls.captured
		.startIntake(records, { ...intake, isGone: () => false })
		.stop();
	expect(existsSync(dayFile(9))).toBe(false);
	expect(existsSync(dayFile(0))).toBe(true);
	appendFileSync(
		dayFile(0),
		`${callLines(33, 2, NOW - 500, tagsOf("think")).join("\n")}\n`,
	);
	expect(Calls.captured.readNow(records, intake)).toBe(1);
	expect(records.captured.count()).toBe(1);
});
