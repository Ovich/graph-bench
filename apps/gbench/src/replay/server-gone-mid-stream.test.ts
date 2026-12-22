// V1-5 (T12): a version's server killed mid-replay, its stream cut after the state was written, is met mid-stream: the
// answer is the gone server's (URL, port, its process, its log's end), never only "its server's stream broke".
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CaseRecord } from "../records";
import { Replay, ReplayEnded, type ReplayTarget } from ".";

test("a version server killed while it streams a replay gives the gone server's answer", async () => {
	let kill = () => {};
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		idleTimeout: 0,
		fetch(request) {
			const path = new URL(request.url).pathname;
			if (path === "/threads") return Response.json({ thread_id: "t1" });
			if (path.endsWith("/state") && request.method === "GET")
				return Response.json({
					values: {},
					next: ["write"],
					tasks: [],
					metadata: {},
				});
			if (path.endsWith("/state")) return Response.json({});
			if (path.endsWith("/runs/stream"))
				return new Response(
					new ReadableStream({
						start(controller) {
							controller.enqueue(
								new TextEncoder().encode(
									`event: metadata\ndata: ${JSON.stringify({ run_id: "run-1" })}\n\n`,
								),
							);
							// killed right after it began to answer
							setTimeout(kill, 50);
						},
					}),
					{ headers: { "content-type": "text/event-stream" } },
				);
			return new Response("no", { status: 404 });
		},
	});
	kill = () => server.stop(true);
	const port = server.port as number;
	const log = join(mkdtempSync(join(tmpdir(), "gbench-gone-")), "v4.log");
	writeFileSync(log, "Server running\nPOST /threads/t1/runs/stream\nkilled\n");
	const ended = spawnSync(process.execPath, ["-e", "0"], {
		windowsHide: true,
	}).pid;
	const url = `http://127.0.0.1:${port}`;
	const target = {
		version: { name: "v4" },
		served: { url, port, pid: ended, log },
		connection: { url, headers: {} },
		assistantId: "a",
		steps: [],
	} as unknown as ReplayTarget;
	const found = {
		name: "r1",
		graph: "intake",
		node: "write",
		asNode: "__start__",
		input: {},
	} as unknown as CaseRecord;
	const replayed = Replay.replayOnce(target, found, {
		id: "exp:1/r1/v4/1",
		priceOf: () => 0,
	});
	await expect(replayed).rejects.toMatchObject({
		end: { kind: "unreachable" },
	});
	await expect(replayed).rejects.toBeInstanceOf(ReplayEnded);
	await expect(replayed).rejects.toThrow(
		`v4's server at ${url} does not answer: nothing listens on port ${port}, its process (PID ${ended}) has exited; its log: ${log}, ending:\nServer running\nPOST /threads/t1/runs/stream\nkilled`,
	);
});
