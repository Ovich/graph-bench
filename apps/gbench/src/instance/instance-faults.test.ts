// T12: how the bench itself stands, told truly, each proved by an injected fault: a rejection nothing caught, an instance
// busy (migrating its records) or gone, one opened in place under another name, a project already served.
import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT } from "@graph-bench/contracts";
import { doctor, doctorText } from "../doctor";
import { instanceLines } from "../doctor/standing-lines";
import { answerOfBusy } from "./busy-instance";
import { Instance, verbFailureAnswer } from "./index";
import {
	canonicalFolder,
	projectFolderOf,
	writeBusyWith,
	writeInstanceRecord,
} from "./instance-record";

const saved = {
	GBENCH_HOME: process.env.GBENCH_HOME,
	GBENCH_NO_HUB: process.env.GBENCH_NO_HUB,
};
beforeAll(() => {
	process.env.GBENCH_HOME = mkdtempSync(join(tmpdir(), "gbench-faults-home-"));
	process.env.GBENCH_NO_HUB = "1";
});
afterAll(() => {
	for (const [name, value] of Object.entries(saved))
		if (value === undefined) delete process.env[name];
		else process.env[name] = value;
});
const stops: (() => void)[] = [];
afterEach(() => {
	for (const stop of stops.splice(0)) stop();
});

function projectFolder(): string {
	const folder = join(mkdtempSync(join(tmpdir(), "gbench-faults-")), "project");
	mkdirSync(folder);
	return projectFolderOf(canonicalFolder(folder));
}

/** A stand-in instance on a free port: its ping answers as `pingFolder`, or never within the bound. */
function standIn(
	folder: string,
	ping: "answers" | "silent",
	pingFolder = folder,
) {
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		async fetch() {
			if (ping === "silent") await Bun.sleep(3_000);
			return Response.json({
				folder: pingFolder,
				pid: process.pid,
				version: "0.0.0",
				authHeader: false,
			});
		},
	});
	stops.push(() => server.stop(true));
	writeInstanceRecord({
		folder,
		port: server.port as number,
		secret: "s",
		pid: process.pid,
		startedAt: new Date().toISOString(),
	});
	return server.port as number;
}

test("a rejection nothing caught is kept as the process's fault: the process lives on", async () => {
	const script = `
		import { keepProcessAlive, processFaultLine } from ${JSON.stringify(join(import.meta.dir, "..", "lib", "process-fault.ts"))};
		keepProcessAlive();
		Promise.reject(new Error("a background job broke"));
		setTimeout(() => console.log("alive:", processFaultLine()), 50);`;
	const ran = Bun.spawn(["bun", "-e", script], {
		stdout: "pipe",
		stderr: "pipe",
		windowsHide: true,
	});
	const said = await new Response(ran.stdout).text();
	expect(await ran.exited).toBe(0);
	expect(said).toContain(
		"alive: a background job failed: a background job broke",
	);
});

test("a busy instance is exit 3, the same line as next:, saying what it is busy with; never --stop", async () => {
	const folder = projectFolder();
	const port = standIn(folder, "silent");
	writeBusyWith(folder, "migrating records 10 → 11");
	const busy = await answerOfBusy(
		{ folder, port, secret: "s", pid: process.pid, startedAt: null },
		process.pid,
		async () => null,
		200,
	).catch((error: unknown) => error);
	const answer = verbFailureAnswer(busy, "gbench://project", [
		"judge",
		"exp:1",
	]);
	expect(answer.exit).toBe(EXIT.stillRunning);
	expect(answer.next).toEqual(["gbench judge exp:1"]);
	expect(answer.text).toContain(
		`instance busy (pid ${process.pid}) on :${port}, migrating records 10 → 11`,
	);
	const standing = await Instance.read(folder);
	expect(standing).toMatchObject({
		state: "busy",
		busyWith: "migrating records 10 → 11",
	});
	writeBusyWith(folder, null);
});

test("a bench gone while it answered is exit 1, saying it is gone, the same line starting it again", () => {
	const answer = verbFailureAnswer(
		Object.assign(new Error("socket closed"), { code: "ECONNRESET" }),
		"gbench://project",
		["show", "g/r1"],
	);
	expect(answer.exit).toBe(EXIT.failed);
	expect(answer.text).toContain("the bench is gone");
	expect(answer.next).toEqual(["gbench show g/r1"]);
});

test("T47: a line that goes on, held past its bound, is exit 3 and the same line; @interrupted is a run's alone", () => {
	const timedOut = new DOMException("timed out", "TimeoutError");
	const start = verbFailureAnswer(timedOut, "gbench://project", [
		"start",
		"experiments/intake.yaml",
	]);
	expect(start.exit).toBe(EXIT.stillRunning);
	expect(start.next).toEqual(["gbench start experiments/intake.yaml"]);
	expect(
		verbFailureAnswer(timedOut, "gbench://project", ["run", "intake"]).next,
	).toEqual(["gbench show '@interrupted'", "gbench doctor"]);
});

test("an instance that answers under another name for its folder (opened in place) reads running, never 'not running'", async () => {
	const folder = projectFolder();
	standIn(folder, "answers", "C:/elsewhere/opened-in-place");
	const standing = await Instance.read(folder);
	expect(standing?.state).toBe("running");
	expect(doctorText({ ...emptyReport, instance: standing })).toContain(
		`running (pid ${process.pid}, answered in`,
	);
});

test("doctor never offers to serve a project whose graphs a server already answers with", async () => {
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch(request) {
			const path = new URL(request.url).pathname;
			if (path === "/ok") return Response.json({ ok: true });
			if (path === "/info")
				return Response.json({ langgraph_js_version: "0.0.0" });
			if (path === "/assistants/search")
				return Response.json([{ graph_id: "application", assistant_id: "a1" }]);
			return new Response("no", { status: 404 });
		},
	});
	stops.push(() => server.stop(true));
	const folder = projectFolder();
	writeFileSync(
		join(folder, "langgraph.json"),
		JSON.stringify({
			node_version: "22",
			graphs: { application: "./graph.ts:graph" },
		}),
	);
	const url = `http://127.0.0.1:${server.port}`;
	const text = doctorText(await doctor(folder, { url }));
	expect(text).toContain(`project: served at ${url}`);
	expect(text).not.toContain("project: serve it with");
});

const emptyReport = {
	servers: [],
	auth: "auth: none",
	prices: "prices: shipped",
	instance: null,
	langgraphConfig: null,
	captureWriters: [],
	anyServerDown: false,
	next: [],
};

test("T108b: an instance that stopped itself idle is said so by doctor; one stopped otherwise is not running alone", async () => {
	const folder = projectFolder();
	const at = { folder, port: 1, secret: "s", pid: null, startedAt: null };
	writeInstanceRecord({ ...at, stoppedIdle: true });
	const idle = await Instance.read(folder);
	expect(idle).toEqual({ port: 1, state: "not-running", stoppedIdle: true });
	expect(instanceLines(idle)).toEqual([
		"instance  port 1  not running (it stops itself 2 min after its servers fall silent, 10 with none attached; any verb starts it)",
	]);
	writeInstanceRecord(at);
	expect(instanceLines(await Instance.read(folder))).toEqual([
		"instance  port 1  not running",
	]);
});
