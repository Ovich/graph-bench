// The page apart from the machinery, on a whole instance (page-apart#D2, #D11): a command goes to the machinery's own port
// and answers while the page's thread is blocked; a thread that ends is started again, said in the log, then ends the bench.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freeLoopbackPort } from "../lib/free-port";
import { instanceLogIn } from "../lib/instance-log";
import { Records } from "../records";
import { Instance } from ".";
import {
	canonicalFolder,
	readInstanceRecord,
	writeInstanceRecord,
} from "./instance-record";

const saved = {
	GBENCH_HOME: process.env.GBENCH_HOME,
	GBENCH_NO_HUB: process.env.GBENCH_NO_HUB,
	GBENCH_NO_DISCOVER: process.env.GBENCH_NO_DISCOVER,
	GBENCH_BUILD: process.env.GBENCH_BUILD,
};
const children: Bun.Subprocess[] = [];
beforeAll(() => {
	process.env.GBENCH_HOME = mkdtempSync(join(tmpdir(), "gbench-apart-home-"));
	process.env.GBENCH_NO_HUB = "1";
	process.env.GBENCH_NO_DISCOVER = "1";
	delete process.env.GBENCH_BUILD;
});
afterAll(() => {
	for (const child of children) child.kill();
	for (const [name, value] of Object.entries(saved))
		if (value === undefined) delete process.env[name];
		else process.env[name] = value;
});

/** Waits until `isSo`, 20 s at most. */
async function until(isSo: () => boolean | Promise<boolean>) {
	for (let tries = 0; tries < 400; tries++) {
		if (await isSo()) return;
		await Bun.sleep(50);
	}
	throw new Error("not so within 20 s");
}

/** An instance up, its record written as a command that starts one writes it: the pid last. */
async function bench() {
	const project = join(mkdtempSync(join(tmpdir(), "gbench-apart-")), "project");
	mkdirSync(project);
	const folder = canonicalFolder(project);
	const record = {
		folder,
		port: freeLoopbackPort(),
		secret: "s",
		pid: null,
		startedAt: null,
	};
	writeInstanceRecord(record);
	const child = Bun.spawn(
		["bun", join(import.meta.dir, "ended-page.fixture.ts"), folder],
		{
			env: process.env,
			stdin: "pipe",
			stdout: "pipe",
			stderr: "inherit",
			windowsHide: true,
		},
	);
	children.push(child);
	writeInstanceRecord({
		...record,
		pid: child.pid,
		startedAt: new Date().toISOString(),
	});
	await until(() => readInstanceRecord(folder)?.commandsPort !== undefined);
	const said = child.stdout.getReader();
	return {
		folder,
		child,
		page: `http://127.0.0.1:${record.port}`,
		log: () => {
			try {
				return readFileSync(
					instanceLogIn(Records.recordsFolderOf(folder)),
					"utf8",
				);
			} catch {
				return "";
			}
		},
		tell: async (line: string) => {
			child.stdin.write(`${line}\n`);
			child.stdin.flush();
			await said.read();
		},
	};
}
const stateOf = (page: string, ms: number) =>
	fetch(`${page}/api/state`, { signal: AbortSignal.timeout(ms) }).then(
		({ ok }) => ok,
		() => false,
	);

test("a command answers while the page's thread is blocked", async () => {
	const { folder, page, tell } = await bench();
	expect(await stateOf(page, 5_000)).toBe(true);
	await tell("block 8000");
	expect(await stateOf(page, 1_000)).toBe(false);
	const at = performance.now();
	const answer = await Instance.call(folder, "budget", {
		verb: "budget",
		args: [],
		flags: {},
		folder,
	});
	expect(answer.exit).toBe(0);
	expect(performance.now() - at).toBeLessThan(3_000);
	// still blocked as it answered
	expect(await stateOf(page, 500)).toBe(false);
	expect(await Instance.stop(folder)).toMatchObject({ kind: "stopped" });
	expect(readInstanceRecord(folder)).not.toHaveProperty("commandsPort");
}, 60_000);

test("a stop waits for the process to end, never for the page's thread to be taken down first", async () => {
	const { folder, child, page } = await bench();
	expect(await stateOf(page, 5_000)).toBe(true);
	const at = performance.now();
	expect(await Instance.stop(folder)).toMatchObject({ kind: "stopped" });
	// taken down by itself, the thread alone takes 1.4 s
	expect(performance.now() - at).toBeLessThan(1_200);
	expect(await child.exited).toBe(0);
	expect(await stateOf(page, 500)).toBe(false);
}, 60_000);

test("the page's thread ended is started again, said in instance.log; a 4th end in a minute ends the bench, with why", async () => {
	const { folder, child, page, log, tell } = await bench();
	for (const times of [1, 2, 3]) {
		await tell("end");
		await until(
			() =>
				log().split("the page's thread ended, started again").length ===
				times + 1,
		);
		await until(() => stateOf(page, 1_000));
	}
	expect(child.exitCode).toBeNull();
	await tell("end");
	expect(await child.exited).toBe(0);
	expect(log()).toContain(
		"the bench ends: the page's thread ended 4 times within a minute",
	);
	expect(readInstanceRecord(folder)?.pid).toBeNull();
}, 60_000);
