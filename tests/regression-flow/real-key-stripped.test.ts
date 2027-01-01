// F-no-key for our own tooling (T142): this machine's environment may carry the person's real key, and every process
// inherits it. A run started through tools/capped-run with both keys set reaches the stand-in with no `x-api-key` (an
// app sends whatever ANTHROPIC_API_KEY it inherits, as the SDK does), gbench sees no key, and the home holds none. The
// same run with GBENCH_ALLOW_REAL_KEY=1 does carry the key: the check bites. A small stack: the stand-in alone.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	statSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { killTree } from "../../tools/dev-field/supervisor";
import { REAL_KEY_REMOVED_LINE } from "../../tools/real-key.mjs";
import { mainScript } from "./regression-session";

const repo = resolve(import.meta.dir, "../..");
const FAKE_KEYS = {
	GBENCH_ANTHROPIC_API_KEY: "sk-ant-t142-bench-fake-never-sent",
	ANTHROPIC_API_KEY: "sk-ant-t142-app-fake-never-sent",
};
const scratch = mkdtempSync(join(tmpdir(), "gb-real-key-"));
const home = join(scratch, "home");
const captureFolder = join(scratch, "capture");
/** gbench runs from a folder of its own, never this repository (which serves the examples). */
const folder = join(scratch, "folder");
mkdirSync(home, { recursive: true });
mkdirSync(folder, { recursive: true });
const cappedRun = join(repo, "tools", "capped-run.mjs");
let standIn: ChildProcess | undefined;
let standInUrl = "";

const freePort = () =>
	new Promise<number>((settle) => {
		const server = createServer().listen(0, "127.0.0.1", () => {
			const { port } = server.address() as { port: number };
			server.close(() => settle(port));
		});
	});

beforeAll(async () => {
	const port = await freePort();
	standIn = spawn(
		"node",
		["examples/anthropic-stub/anthropic-stub.mjs", String(port), captureFolder],
		{ cwd: repo, stdio: ["ignore", "pipe", "inherit"], windowsHide: true },
	);
	await new Promise<void>((ready, failed) => {
		standIn?.stdout?.on("data", (chunk: Buffer) => {
			if (chunk.toString().includes("listening")) ready();
		});
		standIn?.on("exit", () => failed(new Error("the stand-in ended")));
	});
	standInUrl = `http://127.0.0.1:${port}`;
});
// `node` can be a launcher that starts the real one as its child (nvm's on Windows): the tree is ended
afterAll(() => {
	if (standIn?.pid) killTree(standIn.pid);
});

/** One command through tools/capped-run, in the scratch folder, the fake keys in its environment as this machine's would be. */
function underCappedRun(command: string[], extra: Record<string, string> = {}) {
	const {
		GBENCH_ANTHROPIC_API_KEY: _bench,
		ANTHROPIC_API_KEY: _app,
		GBENCH_ALLOW_REAL_KEY: _allow,
		GBENCH_HOME: _home,
		...shell
	} = process.env;
	const ran = spawnSync("node", [cappedRun, "--memory-mb", "0", ...command], {
		cwd: folder,
		env: {
			...shell,
			...FAKE_KEYS,
			GBENCH_HOME: home,
			GBENCH_NO_HUB: "1",
			GBENCH_NO_DISCOVER: "1",
			GBENCH_NO_UPDATE_CHECK: "1",
			NO_COLOR: "1",
			...extra,
		},
		encoding: "utf8",
		timeout: 100_000,
		windowsHide: true,
	});
	return { out: ran.stdout, said: ran.stderr, status: ran.status };
}

/** An app's call to the stand-in, carrying the key it inherited the way the SDK picks it up. */
const appCall = () => `
const key = process.env.ANTHROPIC_API_KEY ?? process.env.GBENCH_ANTHROPIC_API_KEY;
const answer = await fetch(${JSON.stringify(`${standInUrl}/v1/messages`)}, {
	method: "POST",
	headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", ...(key ? { "x-api-key": key } : {}) },
	body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 16, messages: [{ role: "user", content: "hi" }] }),
});
console.log("answered", answer.status);`;

/** The `apiKey` word of every call the stand-in captured so far. */
const capturedKeyWords = (): string[] =>
	existsSync(join(captureFolder, "calls.jsonl"))
		? readFileSync(join(captureFolder, "calls.jsonl"), "utf8")
				.trim()
				.split("\n")
				.map((line) => JSON.parse(line).apiKey)
		: [];

function filesUnder(folder: string): { path: string; text: string }[] {
	if (!existsSync(folder)) return [];
	return readdirSync(folder).flatMap((name) => {
		const path = join(folder, name);
		if (statSync(path).isDirectory()) return filesUnder(path);
		return [{ path, text: readFileSync(path).toString("latin1") }];
	});
}

test("a run through capped-run with the keys set: the stand-in gets no x-api-key, gbench sees none, the home holds none", () => {
	const call = underCappedRun(["node", "--input-type=module", "-e", appCall()]);
	expect(call.out).toContain("answered 200");
	expect(call.said).toContain(REAL_KEY_REMOVED_LINE);
	expect(capturedKeyWords()).toEqual(["absent"]);

	const doctor = underCappedRun([
		"bun",
		"--no-env-file",
		mainScript,
		"doctor",
		"--json",
	]);
	expect(doctor.said).toContain(REAL_KEY_REMOVED_LINE);
	expect(doctor.out).toMatch(/"labSends":\s*"not set"/);
	underCappedRun(["bun", "--no-env-file", mainScript, "--stop"]);

	const holding = filesUnder(home)
		.filter(({ text }) =>
			Object.values(FAKE_KEYS).some((key) => text.includes(key)),
		)
		.map(({ path }) => path);
	expect(holding).toEqual([]);
}, 300_000);

test("with GBENCH_ALLOW_REAL_KEY=1 the key does reach the stand-in: the check above can fail", () => {
	const call = underCappedRun(
		["node", "--input-type=module", "-e", appCall()],
		{ GBENCH_ALLOW_REAL_KEY: "1" },
	);
	expect(call.out).toContain("answered 200");
	expect(call.said).not.toContain(REAL_KEY_REMOVED_LINE);
	expect(capturedKeyWords().at(-1)).toBe("present");
}, 100_000);
