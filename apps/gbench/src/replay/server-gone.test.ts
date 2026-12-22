// A replay that meets no server where its version's was (T17): not the version's doing, said with where the server was,
// whether its process lives, and how its log ends.
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CaseRecord } from "../records";
import { Replay, ReplayEnded, type ReplayTarget } from ".";

/** A port that was free a moment ago: nothing listens there. */
const closedPort = () =>
	new Promise<number>((resolve) => {
		const probe = createServer();
		probe.listen(0, "127.0.0.1", () => {
			const { port } = probe.address() as { port: number };
			probe.close(() => resolve(port));
		});
	});

test("a replay meeting nothing on its server's port says where it was, that its process exited, and its log's end", async () => {
	const port = await closedPort();
	const log = join(mkdtempSync(join(tmpdir(), "gbench-gone-")), "v19.log");
	writeFileSync(
		log,
		[
			"Server running at ::1:8544",
			"GET /ok 200",
			"SIGTERM: shutting down",
			"",
		].join("\n"),
	);
	// a process that has ended: its pid names nothing now
	const ended = spawnSync(process.execPath, ["-e", "0"], {
		windowsHide: true,
	}).pid;
	const url = `http://127.0.0.1:${port}`;
	const target = {
		version: { name: "v19" },
		served: { url, port, pid: ended, log },
		connection: { url, headers: {} },
		assistantId: "a",
		steps: [],
	} as unknown as ReplayTarget;
	const found = {
		name: "r1-s1",
		graph: "intake",
		node: "write",
		asNode: "__start__",
		input: {},
	} as unknown as CaseRecord;
	const replayed = Replay.replayOnce(target, found, {
		id: "e1/r1-s1/v19/1",
		priceOf: () => 0,
	});
	await expect(replayed).rejects.toMatchObject({
		end: { kind: "unreachable" },
	});
	await expect(replayed).rejects.toBeInstanceOf(ReplayEnded);
	await expect(replayed).rejects.toThrow(
		`v19's server at ${url} does not answer: nothing listens on port ${port}, its process (PID ${ended}) has exited; its log: ${log}, ending:\nServer running at ::1:8544\nGET /ok 200\nSIGTERM: shutting down`,
	);
});
