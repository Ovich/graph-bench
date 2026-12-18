// SH-MJ1: a replay on a stopped version starts its server and waits for it, its graphs included (a JS server answers
// `/ok` before its first graph read does); a server that fails to start is refused with its cause and its log.
import { afterAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { VerbContext } from "../lib/verb-handler";
import { Records } from "../records";
import { Versions } from "../versions";
import { replayVerb } from "./replay-verb";

const root = mkdtempSync(join(tmpdir(), "gbench-replay-check-"));
const fixtures = join(import.meta.dir, "..", "versions", "fixtures").replaceAll(
	"\\",
	"/",
);
const bun = process.execPath.replaceAll("\\", "/");
const opened: Records[] = [];

afterAll(async () => {
	for (const records of opened) {
		await Versions.stop({ records, folder: "" }, "all").catch(() => {});
		records.close();
	}
	rmSync(root, { recursive: true, force: true });
});

function git(folder: string, ...args: string[]) {
	const result = spawnSync(
		"git",
		["-C", folder, "-c", "user.email=t@t", "-c", "user.name=t", ...args],
		{ encoding: "utf8", windowsHide: true },
	);
	if (result.status !== 0) throw new Error(result.stderr);
}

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
		tag: "t",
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
		set: "tuning",
	});
	const context = {
		folder: repo,
		clock,
		authHeader: undefined,
		records,
	} as VerbContext<Records>;
	return { records, context, repo };
}

const replayDry = (context: VerbContext<Records>) =>
	replayVerb(context, {
		verb: "replay",
		args: ["c1"],
		flags: { version: "original", dry: true, for: "20" },
		folder: context.folder,
	});

test("on a stopped version its server is started and waited for, its graphs read once they load: the replay answers", async () => {
	const { context, records } = await projectServing("warming", "warming");
	expect(records.versions.get("original")?.pid).toBeUndefined();
	const answer = await replayDry(context);
	expect(answer.text).toContain("c1 on original");
	expect(answer.text).toContain("nothing sent");
	expect(answer.exit).toBe(0);
	expect(records.versions.get("original")?.pid).toBeNumber();
}, 60_000);

test("a serve that fails names its cause and its log", async () => {
	const { context } = await projectServing("crash", "crash");
	const answer = await replayDry(context);
	expect(answer.exit).toBe(2);
	expect(answer.text).toMatch(
		/original not ready: its server ended before it answered; its log: .*original\.log/,
	);
}, 60_000);
