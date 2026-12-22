// What the hooks' tests share: the examples' stand-in on a free port, a client run under a hook, and the records read back.

import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { platform, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type Subprocess, spawn, spawnSync } from "bun";

export const FAKE_KEY = "sk-ant-FAKE-REDACTION-TEST-0123456789abcdef";
const FIRST_TEST_PORT = 2170;
const LAST_TEST_PORT = 2199;
const capturePackage = import.meta.dir;
const repoRoot = resolve(capturePackage, "../../..");

const nodeHookFile = join(capturePackage, "node/capture.mjs");
export const pythonHookFolder = join(capturePackage, "python");
const clientsFolder = join(capturePackage, "fixtures");

async function freePort(): Promise<number> {
	for (let port = FIRST_TEST_PORT; port <= LAST_TEST_PORT; port++) {
		const free = await new Promise<boolean>((done) => {
			const probe = createServer();
			probe.once("error", () => done(false));
			probe.listen(port, "127.0.0.1", () => probe.close(() => done(true)));
		});
		if (free) return port;
	}
	throw new Error(`no free port in ${FIRST_TEST_PORT}-${LAST_TEST_PORT}`);
}

export type StandIn = { url: string; stop(): void };

/** The examples' stand-in for Anthropic, answering at once, stopped by the PID this started. */
export async function startStandIn(): Promise<StandIn> {
	const port = await freePort();
	const process = spawn(
		[
			"node",
			join(repoRoot, "examples/anthropic-stub/anthropic-stub.mjs"),
			String(port),
		],
		{
			env: { ...Bun.env, STUB_FIRST_MS: "0", STUB_TOKEN_MS: "0" },
			stdout: "pipe",
			stderr: "ignore",
			windowsHide: true,
		},
	);
	await untilReady(process, port);
	return { url: `http://127.0.0.1:${port}`, stop: () => process.kill() };
}

async function untilReady(
	process: Subprocess<"ignore", "pipe", "ignore">,
	port: number,
) {
	const reader = process.stdout.getReader();
	const deadline = Date.now() + 10_000;
	let seen = "";
	while (!seen.includes(`:${port}`)) {
		if (Date.now() > deadline)
			throw new Error("the stand-in did not start in 10 s");
		const next = await reader.read();
		if (next.done) throw new Error("the stand-in exited before it was ready");
		seen += new TextDecoder().decode(next.value);
	}
	reader.releaseLock();
}

type ClientRun = {
	exitCode: number;
	output: {
		lengths?: number[];
		firstBody?: string;
		failedCall?: number;
		error?: string;
	};
	captureDir: string;
};

export type Hook = "node" | "python";

/** The longest a client run may take before it is called stalled: a base, and a generous time per call (about 70 ms in use). */
const STALL_BASE_MS = 60_000;
const STALL_PER_CALL_MS = 150;

/** Stops a process and what it started, by PID (`uv run` starts the Python client as its child). */
function killTree(pid: number): void {
	if (platform() === "win32")
		spawnSync(["taskkill", "/PID", String(pid), "/T", "/F"], {
			stdout: "ignore",
			stderr: "ignore",
			windowsHide: true,
		});
	else spawnSync(["kill", "-9", String(pid)], { windowsHide: true });
}

/** Says where a stalled run stopped: the calls the hook saw begin and end, and whether the stand-in still answers. */
async function stallReport(
	hook: Hook,
	baseUrl: string,
	mode: string,
	count: number,
	captureDir: string,
	limitMs: number,
): Promise<string> {
	const lines = capturedLines(captureDir);
	const started = lines.filter((line) => line.type === "start").length;
	const done = lines.filter((line) => line.type === "done").length;
	const standInAnswers = await fetch(`${baseUrl}/v1/messages`, {
		method: "POST",
		body: "{}",
		signal: AbortSignal.timeout(3_000),
	}).then(
		() => true,
		() => false,
	);
	return (
		`the ${hook} client (${mode}, ${count} calls) made no end within ${limitMs / 1000} s: the hook recorded ` +
		`${started} calls started and ${done} done; the stand-in ${standInAnswers ? "still answers a probe, so the stall is in the client or its hook" : "does not answer a probe, so the stall is the stand-in or the OS"}`
	);
}

/** Runs the hook's client against the stand-in with capture on; `extraEnv` adds to the environment (CI, say). */
export async function runClient(
	hook: Hook,
	baseUrl: string,
	mode: string,
	count: number,
	extraEnv: Record<string, string> = {},
): Promise<ClientRun> {
	const captureDir = join(
		mkdtempSync(join(tmpdir(), "gbench-capture-")),
		"capture",
	);
	// recording#D5: the hook keeps a call only while the bench records; `GBENCH_TEST_RECORDING: "off"` leaves the flag out
	const { GBENCH_TEST_RECORDING, ...addedEnv } = extraEnv;
	if (GBENCH_TEST_RECORDING !== "off") {
		mkdirSync(captureDir, { recursive: true });
		writeFileSync(join(captureDir, "recording"), "on\n");
	}
	const env = {
		...Bun.env,
		FAKE_KEY,
		GBENCH_CAPTURE_DIR: captureDir,
		CI: "",
		...addedEnv,
	};
	const args = [baseUrl, mode, String(count)];
	const command =
		hook === "node"
			? [
					"node",
					"--import",
					pathToFileUrl(nodeHookFile),
					join(clientsFolder, "node-client.mjs"),
					...args,
				]
			: [
					"uv",
					"run",
					"--project",
					join(repoRoot, "examples/py-graph"),
					"python",
					"-c",
					"import graph_bench_capture, runpy, sys; sys.argv = sys.argv[1:]; runpy.run_path(sys.argv[0], run_name='__main__')",
					join(clientsFolder, "python_client.py"),
					...args,
				];
	const process = spawn(command, {
		env: {
			...env,
			...(hook === "python" ? { PYTHONPATH: pythonHookFolder } : {}),
		},
		stdout: "pipe",
		windowsHide: true,
		stderr: "pipe",
	});
	// A stall must fail the test fast and say where it is, never hang it: the client's own per-call watchdog is a timer
	// in the client, which a stall inside the hook (a blocked event loop, a lock) would freeze with the rest.
	const limitMs = STALL_BASE_MS + count * STALL_PER_CALL_MS;
	let stalled: string | undefined;
	const watchdog = setTimeout(async () => {
		stalled = await stallReport(
			hook,
			baseUrl,
			mode,
			count,
			captureDir,
			limitMs,
		);
		killTree(process.pid);
	}, limitMs);
	const [stdout, stderr, exitCode] = await Promise.all([
		new Response(process.stdout).text(),
		new Response(process.stderr).text(),
		process.exited,
	]);
	clearTimeout(watchdog);
	const lastLine = stdout.trim().split("\n").at(-1) ?? "";
	let output: ClientRun["output"] = {};
	try {
		output = JSON.parse(lastLine);
	} catch {
		output = { error: `${stdout}\n${stderr}`.slice(0, 2000) };
	}
	if (stalled) output = { ...output, error: stalled };
	return { exitCode, output, captureDir };
}

const pathToFileUrl = (path: string) =>
	new URL(`file:///${path.replaceAll("\\", "/")}`).href;

type CapturedLine = {
	type: string;
	phase?: string;
	id?: string;
	[field: string]: unknown;
};

export function captureFiles(captureDir: string): string[] {
	try {
		return readdirSync(captureDir).filter((name) => name.endsWith(".jsonl"));
	} catch {
		return [];
	}
}

/** Every line the hook wrote in the folder, in file order. */
export function capturedLines(captureDir: string): CapturedLine[] {
	return captureFiles(captureDir).flatMap((name) =>
		readFileSync(join(captureDir, name), "utf8")
			.split("\n")
			.filter(Boolean)
			.map((line) => JSON.parse(line) as CapturedLine),
	);
}

export function capturedBytes(captureDir: string): string {
	return captureFiles(captureDir)
		.map((name) => readFileSync(join(captureDir, name), "latin1"))
		.join("");
}

type AssembledCall = {
	start: CapturedLine;
	requestBody: Buffer;
	response?: CapturedLine;
	responseBody: Buffer;
	done?: CapturedLine;
};

/** The calls of a capture, each call's lines gathered by id. */
export function assembleCalls(lines: CapturedLine[]): AssembledCall[] {
	const byId = new Map<string, AssembledCall>();
	const chunkPieces = new Map<string, Buffer[]>();
	for (const line of lines) {
		if (!line.id) continue;
		if (line.type === "start")
			byId.set(line.id, {
				start: line,
				requestBody: Buffer.alloc(0),
				responseBody: Buffer.alloc(0),
			});
		const call = byId.get(line.id);
		if (!call) continue;
		if (line.type === "request_body")
			call.requestBody = Buffer.from(String(line.b64), "base64");
		if (line.type === "response") call.response = line;
		if (line.type === "chunk")
			chunkPieces.set(line.id, [
				...(chunkPieces.get(line.id) ?? []),
				Buffer.from(String(line.b64), "base64"),
			]);
		if (line.type === "done") call.done = line;
	}
	for (const [id, pieces] of chunkPieces) {
		const call = byId.get(id);
		if (call) call.responseBody = Buffer.concat(pieces);
	}
	return [...byId.values()];
}

/** Runs a short script in a process that loads the hook with no GBENCH_CAPTURE_DIR set; the script's stdout is returned. */
export async function runHookLoadedWithoutCaptureDir(
	hook: Hook,
	script: string,
	workingFolder: string,
): Promise<string> {
	const env = {
		...Bun.env,
		CI: "",
		PYTHONDONTWRITEBYTECODE: "1",
		GBENCH_CAPTURE_DIR: "",
	};
	const command =
		hook === "node"
			? [
					"node",
					"--import",
					pathToFileUrl(nodeHookFile),
					"--input-type=module",
					"-e",
					script,
				]
			: [
					"uv",
					"run",
					"--project",
					join(repoRoot, "examples/py-graph"),
					"python",
					"-c",
					`import graph_bench_capture\n${script}`,
				];
	const process = spawn(command, {
		cwd: workingFolder,
		env: {
			...env,
			...(hook === "python" ? { PYTHONPATH: pythonHookFolder } : {}),
		},
		stdout: "pipe",
		stderr: "pipe",
		windowsHide: true,
	});
	const [stdout, , exitCode] = await Promise.all([
		new Response(process.stdout).text(),
		new Response(process.stderr).text(),
		process.exited,
	]);
	if (exitCode !== 0) throw new Error(`${hook} script failed: ${stdout}`);
	return stdout.trim();
}

const jsExample = join(repoRoot, "examples/js-graph");

/** The JS example's dependencies, installed once as the run-graph-bench skill does (`uv run` does the same for Python). */
function jsExampleInstalled(): void {
	if (existsSync(join(jsExample, "node_modules/@langchain/langgraph"))) return;
	const installed = spawnSync(
		["npx", "-y", "yarn@1.22.22", "install", "--frozen-lockfile"],
		{ cwd: jsExample, stdout: "pipe", stderr: "pipe", windowsHide: true },
	);
	if (installed.exitCode !== 0)
		throw new Error(
			`examples/js-graph: yarn install failed: ${installed.stderr.toString().slice(-2000)}`,
		);
}

export type IntakeAppRun = {
	exitCode: number;
	output: { notes?: string[][]; appStore?: string[]; error?: string };
	lines: CapturedLine[];
};

/**
 * Runs the JS example's in-process app (`scripts/intake-app.ts`) under the Node hook, against the stand-in: `hook.json`
 * as given (none for null), the Record switch on unless `recording` is false, a replay's seeds in their own folder; into
 * a capture folder of its own unless given one, whose hook.json and switch are then left as they are.
 */
export async function runIntakeApp(
	baseUrl: string,
	args: string[],
	{
		recording = true,
		hookSettings = { servedGraphs: ["intake_js", "profile_reading_js"] },
		seeds = {},
		runner = "node",
		captureDir: given,
	}: {
		recording?: boolean;
		hookSettings?: object | null;
		seeds?: Record<string, object>;
		runner?: "node" | "tsx";
		captureDir?: string;
	} = {},
): Promise<IntakeAppRun> {
	jsExampleInstalled();
	const folder = mkdtempSync(join(tmpdir(), "gbench-store-"));
	const captureDir = given ?? join(folder, "capture");
	const seedsDir = join(folder, "store-seeds");
	mkdirSync(captureDir, { recursive: true });
	mkdirSync(seedsDir);
	if (!given && hookSettings)
		writeFileSync(join(captureDir, "hook.json"), JSON.stringify(hookSettings));
	if (!given && recording) writeFileSync(join(captureDir, "recording"), "on\n");
	for (const [replay, seed] of Object.entries(seeds))
		writeFileSync(join(seedsDir, `${replay}.json`), JSON.stringify(seed));
	const hookImport = ["--import", pathToFileUrl(nodeHookFile)];
	const command =
		runner === "node"
			? ["node", ...hookImport, "scripts/intake-app.ts", ...args]
			: ["npx", "-y", "tsx@4", "scripts/intake-app.ts", ...args];
	const process = spawn(command, {
		cwd: jsExample,
		env: {
			...Bun.env,
			CI: "",
			ANTHROPIC_API_KEY: FAKE_KEY,
			ANTHROPIC_BASE_URL: baseUrl,
			GBENCH_CAPTURE_DIR: captureDir,
			GBENCH_STORE_SEEDS: seedsDir,
			...(runner === "tsx" ? { NODE_OPTIONS: hookImport.join(" ") } : {}),
		},
		stdout: "pipe",
		stderr: "pipe",
		windowsHide: true,
	});
	const [stdout, stderr, exitCode] = await Promise.all([
		new Response(process.stdout).text(),
		new Response(process.stderr).text(),
		process.exited,
	]);
	let output: IntakeAppRun["output"];
	try {
		output = JSON.parse(stdout.trim().split("\n").at(-1) ?? "");
	} catch {
		output = { error: `${stdout}\n${stderr}`.slice(-3000) };
	}
	return { exitCode, output, lines: capturedLines(captureDir) };
}
