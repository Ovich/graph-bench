// SH-MJ1: a replay on a stopped version starts its server and waits for it, its graphs included (a JS server answers
// `/ok` before its first graph read does); a server that fails to start is refused with its cause and its log.

import { afterAll, expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git } from "../lib/git-fixture";
import { processIsAlive } from "../lib/process-alive";
import { endProcessTree } from "../lib/process-tree";
import { type CaseRecord, Records } from "../records";
import { VersionServerEnded, Versions, type VersionsAt } from "../versions";
import { checkVersion, isDrawn } from "./replay-check";

const root = mkdtempSync(join(tmpdir(), "gbench-replay-check-"));
const fixtures = join(import.meta.dir, "..", "versions", "fixtures").replaceAll(
	"\\",
	"/",
);
const bun = process.execPath.replaceAll("\\", "/");
const opened: Records[] = [];

// T129: each stop waits on its own bounds (its server's PID tree, its port free); under load that is past the hook's
// default 5 s, and a stop cut short would run on into the next file, its servers stopped as not this file's
afterAll(async () => {
	for (const records of opened) {
		await Versions.stop({ records, folder: "" }, "all").catch(() => {});
		records.close();
	}
	rmSync(root, { recursive: true, force: true });
}, 60_000);

/** A repository serving the fake server in `mode`, the original pinned (stopped), and one case of agent_js at write. */
async function projectServing(name: string, mode: string) {
	const repo = join(root, name);
	mkdirSync(repo, { recursive: true });
	writeFileSync(
		join(repo, "gbench.json"),
		JSON.stringify({
			versions: {
				serve: `"${bun}" "${fixtures}/fake-agent-server.ts" {port} ${mode}`,
			},
		}),
	);
	git(repo, "init", "-q", "-b", "main");
	git(repo, "add", ".");
	git(repo, "commit", "-qm", "one");
	const clock = () => new Date("2026-12-18T12:00:00Z");
	const records = Records.open(repo, {
		home: join(root, `${name}-home`),
		clock,
	});
	opened.push(records);
	await Versions.pinOriginal({ records, folder: repo }, "main");
	records.cases.add({
		name: "c1",
		graph: "agent_js",
		node: "write",
		namespace: "",
		sourceRun: "r-c1",
		taskId: "t-c1",
		step: 1,
		input: { topic: "x" },
		asNode: "plan",
		configurable: {},
		startedAt: clock().toISOString(),
		calls: 1,
	});
	const notes: string[] = [];
	const at = { records, folder: repo, notes } as VersionsAt;
	const check = (changed: Partial<CaseRecord> = {}) =>
		checkVersion(
			at,
			"original",
			[{ ...(records.cases.get("c1") as CaseRecord), ...changed }],
			{
				hook: {
					nodeFile: "",
					nodeOptionsFor: () => "",
					refusalIn: () => undefined,
				},
			},
		);
	return { records, check, notes, repo, home: join(root, `${name}-home`) };
}

test("on a stopped version its server is started and waited for, its graphs read once they load: the case can be replayed there", async () => {
	const { check, records } = await projectServing("warming", "warming");
	expect(records.versions.get("original")?.pid).toBeUndefined();
	const target = await check();
	expect(target.version.name).toBe("original");
	expect(target.assistantId).toBeString();
	expect(records.versions.get("original")?.pid).toBeNumber();
}, 60_000);

test("a serve that fails names its cause and its log", async () => {
	const { check } = await projectServing("crash", "crash");
	await expect(check()).rejects.toThrow(
		/original not ready: its server ended before it answered: fake server: cannot load graph agent_js; its log: .*original\.log/,
	);
}, 60_000);

test("a node is found in the drawing by its first two levels; a subgraph drawn without its insides passes by its own node", () => {
	const deep = ["intake", "chapter:plan", "chapter:section", "finish"];
	expect(isDrawn(deep, ["intake"])).toBe(true);
	expect(isDrawn(deep, ["chapter", "section", "write"])).toBe(true);
	expect(isDrawn(deep, ["chapter", "write"])).toBe(false);
	expect(isDrawn(deep, ["outline"])).toBe(false);
	// research_js: its subgraph reached by Send is drawn as one node
	const sent = ["plan", "research", "write"];
	expect(isDrawn(sent, ["research", "think"])).toBe(true);
	expect(isDrawn(sent, ["review", "think"])).toBe(false);
});

test("a step that is gone is refused; a state field its cases hold and it lacks is said, and the version replayed all the same", async () => {
	const { check, notes } = await projectServing("look", "slow-schemas 0");
	await expect(check({ node: "review" })).rejects.toThrow(
		"not replayable: original's agent_js has no step review",
	);
	expect(notes).toEqual([]);
	const target = await check({ input: { topic: "x", tone: "warm" } });
	expect(target.steps).toEqual(["plan", "write"]);
	expect(notes).toEqual([
		"original's agent_js has no state field tone, which its cases hold: replayed without",
	]);
}, 60_000);

test("C3-3: a server whose schemas take seconds is started once: every look after the first is on it, never on a server started again", async () => {
	const { check, records } = await projectServing(
		"slow-schemas",
		"slow-schemas 4000",
	);
	const first = await check();
	const second = await check();
	const third = await check();
	expect(second.served).toMatchObject({ reused: true, pid: first.served.pid });
	expect(third.served).toMatchObject({ reused: true, pid: first.served.pid });
	expect(existsSync(join(Versions.logsOf(records), "original.1.log"))).toBe(
		false,
	);
}, 90_000);

test("C3-3: a server of this instance still running, as given, but slow to answer /ok is busy, not gone: reused, never started again", async () => {
	const { records } = await projectServing("busy-ok", "busy-ok");
	const at = { records, folder: records.project.folder } as VersionsAt;
	const hook = {
		nodeFile: "",
		nodeOptionsFor: () => "",
		refusalIn: () => undefined,
	};
	const first = await Versions.serve(at, "original", { hook, readyLimitS: 30 });
	const again = await Versions.serve(at, "original", { hook, readyLimitS: 30 });
	expect(again).toMatchObject({ reused: true, pid: first.pid });
	expect(existsSync(join(Versions.logsOf(records), "original.1.log"))).toBe(
		false,
	);
}, 90_000);

test("C3-3: a server whose every answer is held past a read's own bound is checked, its graphs read as one request waited on, never refused as not answering", async () => {
	const { check } = await projectServing("held", "held 0");
	const target = await check();
	expect(target.assistantId).toBe("a1");
	expect(target.steps).toEqual(["plan", "write"]);
}, 60_000);

test("a server that answers but can't read its graph's schemas ends the check within seconds: the cause under its error, its log, what to fix", async () => {
	const { check } = await projectServing("schemas-fail", "schemas-fail");
	const beganMs = performance.now();
	const failed = await check().catch((error) => error);
	expect(performance.now() - beganMs).toBeLessThan(20_000);
	expect(failed).toBeInstanceOf(VersionServerEnded);
	expect(failed.message).toMatch(
		/^original not ready: its server answers, but fails reading its state schema: Error: Failed to find export "graph"; its log: .*original\.log$/,
	);
	expect(failed.fixFirst).toEqual([
		"fix the code its log names and commit, then:",
	]);
}, 60_000);

test("a server whose schemas run out of time is only slow: read again until they answer", async () => {
	const { check } = await projectServing(
		"schemas-time-out",
		"schemas-time-out 5",
	);
	expect((await check()).steps).toEqual(["plan", "write"]);
}, 60_000);

/** A server another bench process started and left running, as one killed does. */
function leftByKilledBench(
	repo: string,
	home: string,
): { pid: number; port: number } {
	const earlier = Bun.spawnSync(
		[bun, `${fixtures}/served-by-earlier-bench.ts`, repo, home],
		{ stdout: "pipe", stderr: "pipe", windowsHide: true, timeout: 60_000 },
	);
	return JSON.parse(
		earlier.stdout.toString().trim().split("\n").at(-1) ?? "{}",
	) as {
		pid: number;
		port: number;
	};
}

test("C3-3: a server an earlier bench process started, left running as a killed instance leaves it, is taken over: stopped and started anew, never reused", async () => {
	const { records, repo, home } = await projectServing("earlier", "");
	const left = leftByKilledBench(repo, home);
	expect(processIsAlive(left.pid)).toBe(true);
	const said: string[] = [];
	const served = await Versions.serve(
		{ records, folder: repo, say: (line) => said.push(line) } as VersionsAt,
		"original",
		{
			hook: {
				nodeFile: "",
				nodeOptionsFor: () => "",
				refusalIn: () => undefined,
			},
			readyLimitS: 30,
		},
	);
	expect(served.reused).toBe(false);
	expect(served.pid).not.toBe(left.pid);
	expect(processIsAlive(left.pid)).toBe(false);
	expect(said).toContain(
		"original: its server was started by an earlier bench, whose replays may still run on it: started again",
	);
}, 90_000);

test("S20.2: the servers a killed bench left are ended as the next one starts, before any of the project starts again", async () => {
	const { records, check, notes, repo, home } = await projectServing(
		"killed",
		"slow-schemas 0",
	);
	const left = leftByKilledBench(repo, home);
	expect(processIsAlive(left.pid)).toBe(true);
	const ending = Versions.endServersLeft(records);
	const { served } = await check();
	expect(served.reused).toBe(false);
	expect(processIsAlive(left.pid)).toBe(false);
	expect(notes).toEqual([]);
	await ending;
	expect(processIsAlive(served.pid)).toBe(true);
	// those of its own stay up
	await Versions.endServersLeft(records);
	expect((await check()).served).toMatchObject({
		reused: true,
		pid: served.pid,
	});
}, 90_000);

test("S20.2: a kept server's PID given to a later program: not waited on, not ended, the version's server started again", async () => {
	const { records, check, notes } = await projectServing(
		"later-program",
		"slow-schemas 0",
	);
	const first = (await check()).served;
	const later = Bun.spawn([bun, "-e", "setInterval(() => {}, 1000)"], {
		windowsHide: true,
	});
	await endProcessTree(first.pid);
	records.versions.serving("original", {
		port: first.port,
		pid: later.pid,
		copied: [],
	});
	const startedMs = performance.now();
	const again = (await check()).served;
	expect(performance.now() - startedMs).toBeLessThan(30_000);
	expect(again.pid).not.toBe(later.pid);
	expect(processIsAlive(later.pid)).toBe(true);
	expect(notes).toEqual([
		"original: its server had ended since it was last used: started again",
	]);
	later.kill();
}, 90_000);
