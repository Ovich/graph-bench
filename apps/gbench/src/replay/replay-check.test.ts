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
import { type CaseRecord, Records } from "../records";
import { Versions, type VersionsAt } from "../versions";
import { checkReplay, isDrawn } from "./replay-check";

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
	const at = { records, folder: repo } as VersionsAt;
	const check = () =>
		checkReplay(at, records.cases.get("c1") as CaseRecord, "original", {
			hook: {
				nodeFile: "",
				nodeOptionsFor: () => "",
				refusalIn: () => undefined,
			},
		});
	return { records, check };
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

test("C3-3: a server whose schemas take seconds is started once: every case after the first is checked on it, never on a server started again", async () => {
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
