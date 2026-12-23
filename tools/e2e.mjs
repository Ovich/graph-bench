// node tools/e2e.mjs <base port> [spec or test path…]
// The page's e2e and the server-backed tests with nothing skipped: the examples served on the stand-in for Anthropic (no
// key), gbench from source. A name under tests/ or packages/ runs with `bun test`, any other is a Playwright spec of
// apps/page/e2e; with none, every spec. `cache-tool` runs apart, its stand-in slower. Ports used: base … base+8, all free
// before. Every wait is bounded; only what this script started is stopped, by its PID and its tree (on POSIX each
// server leads its own process group, stopped whole; also when a stack fails to come up). Exits 1 when a test failed or
// was skipped, or a process it started outlived it (tools/test-leftovers.mjs). Light by default (T29): Playwright on
// GBENCH_E2E_WORKERS workers (1), every node it starts capped at GBENCH_TEST_NODE_MB of heap (512; past it, the process
// fails loudly). Needs, once: bun install; yarn in examples/js-graph; uv sync in examples/py-graph.
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, openSync } from "node:fs";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { removeRealKeyFromThisProcess } from "./real-key.mjs";
import { scratchBenchHomeForThisProcess } from "./scratch-home.mjs";
import { stopLeftovers } from "./test-leftovers.mjs";

const [basePort, ...asked] = process.argv.slice(2);
if (!basePort)
	throw new Error("node tools/e2e.mjs <base port> [spec or test path…]");
const root = resolve(import.meta.dirname, "..");
// the person's key in this machine's environment reaches nothing this script starts (T142)
removeRealKeyFromThisProcess();
// nor runs in the person's bench home: a scratch one unless one is named, the person's own refused (C3-1)
scratchBenchHomeForThisProcess();
const base = Number(basePort);
const logs = mkdtempSync(join(tmpdir(), "gbench-e2e-logs-"));
const PACED = [
	"calls-tool",
	"graph-tool-review",
	"frame-smoke",
	"run-switch",
	"not-attached",
	"index-page",
	"nothing-moves",
	"components-gate",
	"regression-checklist",
];
const NEEDS_NO_SERVER = [
	"frame-smoke",
	"run-switch",
	"not-attached",
	"index-page",
	"nothing-moves",
	"components-gate",
	"regression-checklist",
];
const specs = asked.length ? asked : [...PACED, "cache-tool"];
const isTest = (name) => /^(tests|packages)[\\/]/.test(name);
const started = [];
const startedMs = Date.now();
const WORKERS = `--workers=${process.env.GBENCH_E2E_WORKERS ?? 1}`;
// the examples run near 300 MB, the stand-in near 70 MB (T29): a cap over that, never the machine's memory
const CAPPED = {
	NODE_OPTIONS: [
		process.env.NODE_OPTIONS,
		`--max-old-space-size=${process.env.GBENCH_TEST_NODE_MB ?? 512}`,
	]
		.filter(Boolean)
		.join(" "),
};

const isHeld = (port) =>
	new Promise((done) => {
		let left = 2;
		for (const host of ["127.0.0.1", "::1"]) {
			const socket = createConnection({ port, host });
			socket.on("connect", () => {
				socket.destroy();
				done(true);
			});
			socket.on("error", () => {
				if (--left === 0) done(false);
			});
		}
	});
async function until(what, limitMs, check) {
	const end = Date.now() + limitMs;
	while (Date.now() < end) {
		if (await check()) return;
		await new Promise((next) => setTimeout(next, 250));
	}
	throw new Error(`${what}: not ready after ${limitMs / 1000} s, see ${logs}`);
}
function start(name, command, args, cwd, env) {
	const log = openSync(join(logs, `${name}.log`), "w");
	const child = spawn(command, args, {
		cwd,
		env: { ...process.env, ...CAPPED, ...env },
		stdio: ["ignore", log, log],
		windowsHide: true,
		shell: process.platform === "win32" && command !== process.execPath,
		// its own process group on POSIX, so the server npx or uv starts below it stops with it
		detached: process.platform !== "win32",
	});
	started.push(child.pid);
}
/** Ends a process this script started and everything below it. */
function stopTree(pid) {
	if (process.platform === "win32") {
		spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"]);
		return;
	}
	try {
		process.kill(-pid, "SIGKILL");
	} catch {
		// the group is gone already
	}
}
/** Whether anything this script started as `pid` still runs: its process group on POSIX, the process on Windows. */
function stillRuns(pid) {
	try {
		process.kill(process.platform === "win32" ? pid : -pid, 0);
		return true;
	} catch {
		return false;
	}
}
/** How long the stops may take to land before what still runs is counted as left (T81). */
const STOPS_LAND_MS = 10_000;
const answers = (url) =>
	fetch(url, { signal: AbortSignal.timeout(2000) })
		.then((answer) => answer.ok)
		.catch(() => false);

/** The stand-in, then the examples that call it. */
async function serve(stub, pace, { js, py }) {
	start(
		`stand-in-${stub}`,
		process.execPath,
		[
			"examples/anthropic-stub/anthropic-stub.mjs",
			String(stub),
			join(logs, "capture"),
		],
		root,
		{ STUB_FIRST_MS: String(pace.first), STUB_TOKEN_MS: String(pace.token) },
	);
	await until("the stand-in", 10_000, () => isHeld(stub));
	const to = {
		ANTHROPIC_BASE_URL: `http://127.0.0.1:${stub}`,
		ANTHROPIC_API_URL: `http://127.0.0.1:${stub}`,
		ANTHROPIC_API_KEY: "stub-not-a-key",
		LANGSMITH_TRACING: "false",
	};
	if (js)
		start(
			`js-${js}`,
			"npx",
			[
				"@langchain/langgraph-cli",
				"dev",
				"--no-browser",
				"--no-reload",
				// bound to `localhost` it takes ::1 on some Linux hosts, where clients reach 127.0.0.1 (T77)
				"--host",
				"127.0.0.1",
				"--port",
				String(js),
			],
			join(root, "examples/js-graph"),
			to,
		);
	if (py)
		start(
			`py-${py}`,
			"uv",
			[
				"run",
				"langgraph",
				"dev",
				"--no-browser",
				"--no-reload",
				"--port",
				String(py),
			],
			join(root, "examples/py-graph"),
			to,
		);
	if (js)
		await until("the JS example", 90_000, () =>
			answers(`http://127.0.0.1:${js}/ok`),
		);
	if (py)
		await until("the Python example", 90_000, () =>
			answers(`http://127.0.0.1:${py}/ok`),
		);
}

/** One run of `bun test` or Playwright; its passed, failed and skipped counts. */
function run(command, args, env) {
	// the tests take a home of their own, the scratch one by default; the key is gone from this script's environment already
	const ran = spawnSync(command, args, {
		cwd: root,
		env: { ...process.env, GBENCH_NO_HUB: "1", ...CAPPED, ...env },
		encoding: "utf8",
		timeout: 1_500_000,
		maxBuffer: 1e9,
		shell: process.platform === "win32",
	});
	const said = `${ran.stdout}${ran.stderr}`;
	process.stdout.write(said);
	const count = (word) =>
		Number(said.match(new RegExp(`(\\d+) ${word}`))?.[1] ?? 0);
	return {
		passed: count("pass(?:ed)?"),
		failed:
			count("fail(?:ed)?") + (ran.status === 0 || count("fail(?:ed)?") ? 0 : 1),
		skipped: count("skip(?:ped)?"),
	};
}
const servers = (stub, js, py) => ({
	GBENCH_STUB: `http://127.0.0.1:${stub}`,
	GBENCH_STUB_CAPTURE: join(logs, "capture"),
	GBENCH_EXAMPLE_JS: `http://127.0.0.1:${js}`,
	...(py ? { GBENCH_EXAMPLE_PY: `http://127.0.0.1:${py}` } : {}),
});

const results = [];
let smoke;
try {
	for (let port = base; port <= base + 8; port++)
		if (await isHeld(port))
			throw new Error(
				`port ${port} is held by someone else: take another base`,
			);
	const paced = specs.filter((spec) => spec !== "cache-tool");
	if (paced.length) {
		const env = {
			...servers(base, base + 1, base + 2),
			GB_E2E_STUB_PORT: String(base + 7),
			GB_E2E_JS_PORT: String(base + 8),
		};
		if (paced.some((spec) => !NEEDS_NO_SERVER.includes(spec)))
			await serve(
				base,
				{ first: 800, token: 80 },
				{ js: base + 1, py: base + 2 },
			);
		if (paced.includes("frame-smoke")) {
			smoke = {
				cwd: mkdtempSync(join(tmpdir(), "gbench-smoke-")),
				home: mkdtempSync(join(tmpdir(), "gbench-smoke-home-")),
			};
			const opened = spawnSync("bun", [join(root, "apps/gbench/src/main.ts")], {
				cwd: smoke.cwd,
				env: { ...process.env, GBENCH_HOME: smoke.home, GBENCH_NO_HUB: "1" },
				encoding: "utf8",
				timeout: 60_000,
			});
			env.GB_BASE_URL = opened.stdout.match(/https?:\/\/\S+/)?.[0] ?? "";
		}
		const tests = paced.filter(isTest);
		const specsOnly = paced.filter((spec) => !isTest(spec));
		if (specsOnly.length)
			results.push(
				run(
					"bunx",
					["playwright", "test", ...specsOnly, "--reporter=list", WORKERS],
					env,
				),
			);
		if (tests.length) results.push(run("bun", ["test", ...tests], env));
	}
	if (specs.includes("cache-tool")) {
		await serve(base + 5, { first: 3000, token: 300 }, { js: base + 6 });
		results.push(
			run(
				"bunx",
				["playwright", "test", "cache-tool", "--reporter=list", WORKERS],
				servers(base + 5, base + 6),
			),
		);
	}
} finally {
	if (smoke)
		spawnSync("bun", [join(root, "apps/gbench/src/main.ts"), "--stop"], {
			cwd: smoke.cwd,
			env: { ...process.env, GBENCH_HOME: smoke.home, GBENCH_NO_HUB: "1" },
			timeout: 30_000,
		});
	for (const pid of started.reverse()) stopTree(pid);
	// a kill is only asked: the count waits for it to land, the loop free to reap this script's own children (T81)
	await until("the stopped servers to end", STOPS_LAND_MS, () =>
		started.every((pid) => !stillRuns(pid)),
	).catch(() => {});
}
const outlived = started.filter(stillRuns);
for (const pid of outlived)
	console.error(`left running after its stop: pid ${pid} (its group)`);
const left = stopLeftovers(startedMs) + outlived.length;
const sum = (word) => results.reduce((total, each) => total + each[word], 0);
console.log(
	`e2e: ${sum("passed")} passed · ${sum("failed")} failed · ${sum("skipped")} skipped · ${left} left running · logs ${logs}`,
);
process.exit(left || sum("failed") || sum("skipped") || !sum("passed") ? 1 : 0);
