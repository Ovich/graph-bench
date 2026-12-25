// node tools/e2e.mjs <base port> [spec or test path…]
// The page's e2e and the server-backed tests with nothing skipped: the examples served on the stand-in for Anthropic (no
// key), gbench from source. A name under tests/ or packages/ runs with `bun test`, any other is a Playwright spec of
// apps/page/e2e; with none, every spec. `cache-tool` runs apart, its stand-in slower. Ports used: base … base+10, all free
// before. Every wait is bounded; only what this script started is stopped, by its PID and its tree (on POSIX each
// server leads its own process group, stopped whole; also when a stack fails to come up). Exits 1 when a test failed or
// was skipped, or a process it started outlived it (tools/test-leftovers.mjs). Light by default (T29): one thing after
// another, Playwright on one worker. tools/check.mjs asks for more, by the free memory: GBENCH_E2E_WORKERS, Playwright's
// workers; GBENCH_E2E_BESIDE=1, the specs that need no server beside what does; GBENCH_E2E_LANES, what does need one so
// many at a time on the one set of example servers: a bench records every run of the server it is attached to, so no two
// tests share a language's server at a time. Never two servers in one folder (tools/example-copy.mjs). GBENCH_E2E_PROGRESS: a file told each spec
// and test file's end as it comes. With GBENCH_KEEP_MB it stops all
// it started when the machine is left with less. Every node it starts capped at GBENCH_TEST_NODE_MB of heap (512; past
// it, the process fails loudly). Needs, once: bun install; yarn in examples/js-graph; uv sync in examples/py-graph.
import { spawn, spawnSync } from "node:child_process";
import {
	appendFileSync,
	existsSync,
	mkdtempSync,
	openSync,
	readdirSync,
	readFileSync,
} from "node:fs";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { exampleCopy } from "./example-copy.mjs";
import { whenShort } from "./free-memory.mjs";
import { removeRealKeyFromThisProcess } from "./real-key.mjs";
import { markRun } from "./run-mark.mjs";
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
/** Specs that run a graph on the served examples: done before a test's bench listens to the same servers. */
const ON_THE_EXAMPLES = ["calls-tool", "graph-tool-review"];
/** Specs that serve the stand-in and the JS example themselves, each on two ports of its own. */
const SERVE_THEIR_OWN = ["components-gate", "regression-checklist"];
/** What starts servers of its own, by the seconds it takes, the longest first: few at a time, for the memory. */
const WITH_SERVERS = [
	"us5-killed-instance-resume",
	"us6-opens-empty",
	"regression-checklist",
	"us1-fresh-clone",
	"components-gate",
	"us4-whole-graph-replay",
	"cache-tool",
	"us7-served-entry-runs",
	"r02-record-words",
	"us4-start-drafts",
];
/** Test files that never touch the served examples. */
const TESTS_ALONE = [
	"us5-killed-instance-resume",
	"us1-fresh-clone",
	"us4-whole-graph-replay",
	"us7-served-entry-runs",
	"r02-record-words",
	"us4-start-drafts",
	"r09-posts-refused",
	"us9-from-request",
	"us10-lab-tags",
	"stub-modes",
	"stub-input-count",
	"real-key-stripped",
];
const specs = asked.length
	? asked
	: readdirSync(join(root, "apps/page/e2e"))
			.filter((file) => file.endsWith(".spec.ts"))
			.map((file) => file.replace(/\.spec\.ts$/, ""));
const isTest = (name) => /^(tests|packages)[\\/]/.test(name);
const started = [];
/** In the environment of all this script starts: what it may stop at its end, and nothing else (tools/run-mark.mjs). */
const mark = markRun();
const WORKERS = Number(process.env.GBENCH_E2E_WORKERS ?? 1);
const LANES = Number(process.env.GBENCH_E2E_LANES ?? 1);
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
/** Set once everything is being stopped: a lane still going starts nothing more. */
let isStopping = false;
function refuseWhenStopping() {
	if (isStopping) throw new Error("stopping: nothing more is started");
}
function start(name, command, args, cwd, env) {
	refuseWhenStopping();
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
/** Rejects when the machine's free memory stays under GBENCH_KEEP_MB (unset: never): what this script started then stops. */
const shortOfMemory = new Promise((_, reject) => {
	const keepMB = Number(process.env.GBENCH_KEEP_MB ?? 0);
	if (keepMB)
		whenShort(keepMB, (free) =>
			reject(
				new Error(
					`stopped: ${free} MB free on this machine, ${keepMB} to be left`,
				),
			),
		);
});
const answers = (url) =>
	fetch(url, { signal: AbortSignal.timeout(2000) })
		.then((answer) => answer.ok)
		.catch(() => false);

/** The stand-in, then the examples that call it; what stops them. */
async function serve(stub, pace, { js, py }) {
	const before = started.length;
	start(
		`stand-in-${stub}`,
		process.execPath,
		[
			"examples/anthropic-stub/anthropic-stub.mjs",
			String(stub),
			join(logs, `capture-${stub}`),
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
			exampleCopy("js-graph"),
			to,
		);
	if (py)
		start(
			`py-${py}`,
			"uv",
			[
				"run",
				// the example's own packages, as they are: a copy's link is not to be built anew
				"--no-sync",
				"langgraph",
				"dev",
				"--no-browser",
				"--no-reload",
				"--port",
				String(py),
			],
			exampleCopy("py-graph"),
			to,
		);
	// before any wait: what is started beside this from here on is not its own
	const its = started.slice(before);
	if (js)
		await until("the JS example", 90_000, () =>
			answers(`http://127.0.0.1:${js}/ok`),
		);
	if (py)
		await until("the Python example", 90_000, () =>
			answers(`http://127.0.0.1:${py}/ok`),
		);
	return () => {
		for (const pid of its) {
			stopTree(pid);
			started.splice(started.indexOf(pid), 1);
		}
	};
}

/** How long one run of `bun test` or Playwright may take. */
const RUN_LIMIT_MS = 1_500_000;
/** One run of `bun test` or Playwright, what it said printed whole at its end; that, and whether it ended well. */
async function run(name, command, args, env) {
	refuseWhenStopping();
	const from = Date.now();
	const said = [];
	// the tests take a home of their own, the scratch one by default; the key is gone from this script's environment already
	const child = spawn(command, args, {
		cwd: root,
		env: { ...process.env, GBENCH_NO_HUB: "1", ...CAPPED, ...env },
		stdio: ["ignore", "pipe", "pipe"],
		shell: process.platform === "win32",
		windowsHide: true,
		detached: process.platform !== "win32",
	});
	started.push(child.pid);
	for (const stream of [child.stdout, child.stderr])
		stream.setEncoding("utf8").on("data", (text) => said.push(text));
	const limit = setTimeout(() => {
		said.push(`\n${name}: stopped after ${RUN_LIMIT_MS / 1000} s\n`);
		stopTree(child.pid);
	}, RUN_LIMIT_MS);
	const status = await new Promise((done) => child.on("close", done));
	clearTimeout(limit);
	// ended by itself: its number may be another process's by the time this script stops what it started
	started.splice(started.indexOf(child.pid), 1);
	const text = said.join("");
	process.stdout.write(text);
	console.log(`${name}: ${((Date.now() - from) / 1000).toFixed(1)} s`);
	return { text, isGood: status === 0 };
}
/** What each spec or test file still has to run, and those that ended badly. */
const owed = new Map();
const red = new Set();
/** A file's run is over: once all of its runs are, its end goes to GBENCH_E2E_PROGRESS, for a check that goes on. */
function noteEnd(name) {
	owed.set(name, (owed.get(name) ?? 1) - 1);
	const file = process.env.GBENCH_E2E_PROGRESS;
	// what is being stopped did not end by itself
	if (owed.get(name) > 0 || !file || isStopping) return;
	const ends = [...endOf].flatMap(([key, end]) =>
		key.replaceAll("\\", "/").startsWith(`${name}#`) ? [end] : [],
	);
	const isGood = !red.has(name) && !ends.includes("skipped");
	appendFileSync(file, `${JSON.stringify({ name, isGood })}\n`);
}
/** Playwright on these specs, its pictures and reports in a folder of its own: a run beside it empties the shared one. */
async function runSpecs(names, workers, env) {
	const { text, isGood } = await run(
		`specs ${names.length > 1 ? names.length : names[0]}`,
		"bunx",
		[
			"playwright",
			"test",
			// the whole file: a bare name also matches the folder the checkout is in (`waves` in `wt/waves-check`)
			...names.map((name) => `apps/page/e2e/${name}.spec.ts`),
			"--reporter=list",
			`--workers=${workers}`,
			`--output=${join(logs, `pictures-${names[0]}`)}`,
		],
		{ ...env, GBENCH_E2E_WORKERS: String(workers) },
	);
	// its closing lines, `  2 failed`: a test's own name may hold a number and the word
	const count = (word) =>
		Number(
			text.match(new RegExp(`^\\s+(\\d+) ${word}(?: \\(|$)`, "m"))?.[1] ?? 0,
		);
	const failed = count("failed") + count("did not run");
	results.push({
		passed: count("passed"),
		failed: failed + (isGood || failed ? 0 : 1),
		skipped: count("skipped"),
	});
	const isRed = (name) =>
		new RegExp(
			`^\\s+\\d+\\) \\[chromium\\] › .*\\b${name}\\.spec\\.ts:`,
			"m",
		).test(text);
	const named = names.filter(isRed);
	// one skipped, or an end no failure explains: which it was is not known
	const isUnclear = count("skipped") > 0 || (!isGood && !named.length);
	for (const name of names) {
		if (isUnclear || count("did not run") || isRed(name)) red.add(name);
		noteEnd(name);
	}
}
/** How each test ended, by its file and its place in it: one that skips in one language's lane runs in the other's. */
const endOf = new Map();
const ENDS = ["skipped", "passed", "failed"];
/** Test files under `bun test`, each test's end and its seconds in a report beside the logs. */
async function runTests(paths, env) {
	const report = join(logs, `tests-${++reports}.xml`);
	const { isGood } = await run(
		`tests ${paths.length > 1 ? paths.length : paths[0]}`,
		"bun",
		["test", "--reporter=junit", `--reporter-outfile=${report}`, ...paths],
		env,
	);
	const said = existsSync(report) ? readFileSync(report, "utf8") : "";
	const places = new Map();
	let hasFailed = false;
	for (const [, head, isBare, inside = ""] of said.matchAll(
		/<testcase ([^>]*?)(?:(\/)>|>([\s\S]*?)<\/testcase>)/g,
	)) {
		const file = /\bfile="([^"]*)"/.exec(head)?.[1] ?? "";
		const place = (places.get(file) ?? 0) + 1;
		places.set(file, place);
		const end =
			isBare || !/<(skipped|failure|error)/.test(inside)
				? "passed"
				: /<(failure|error)/.test(inside)
					? "failed"
					: "skipped";
		if (end === "failed") {
			hasFailed = true;
			red.add(file.replaceAll("\\", "/"));
		}
		const key = `${file}#${place}`;
		const before = endOf.get(key) ?? "skipped";
		endOf.set(key, ENDS.indexOf(end) > ENDS.indexOf(before) ? end : before);
	}
	// ended badly with no test to name, or with none at all: a file that did not load
	if ((!isGood && !hasFailed) || !places.size) {
		results.push({ passed: 0, failed: 1, skipped: 0 });
		for (const path of paths) red.add(path);
	}
	for (const path of paths) noteEnd(path);
}
const servers = (stub, js, py) => ({
	GBENCH_STUB: `http://127.0.0.1:${stub}`,
	GBENCH_STUB_CAPTURE: join(logs, `capture-${stub}`),
	...(js ? { GBENCH_EXAMPLE_JS: `http://127.0.0.1:${js}` } : {}),
	...(py ? { GBENCH_EXAMPLE_PY: `http://127.0.0.1:${py}` } : {}),
});

const results = [];
let reports = 0;
let smoke;

/** Specs that need no served example, on as many workers as asked. */
async function specsAlone(names) {
	if (!names.length) return;
	const env = {};
	if (names.includes("frame-smoke")) {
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
	await runSpecs(names, WORKERS, env);
}

const PACE = { first: 800, token: 80 };
const nameOf = (file) => basename(file, ".test.ts");
/**
 * Runs jobs as many at a time as there are lanes, in their order, never past what there is of what each holds: one bench
 * at a time on a language's server, and room for so many tests' own servers.
 */
async function inLanes(jobs) {
	const free = { js: 1, py: 1, servers: Math.max(1, LANES - 1) };
	const waiting = [];
	const runner = async () => {
		while (jobs.length) {
			const next = jobs.findIndex(({ holds }) =>
				holds.every((each) => free[each] > 0),
			);
			if (next < 0) {
				// what is left waits for what another lane holds
				await new Promise((done) => waiting.push(done));
				continue;
			}
			const [{ holds, work }] = jobs.splice(next, 1);
			for (const each of holds) free[each]--;
			await work();
			for (const each of holds) free[each]++;
			for (const done of waiting.splice(0)) done();
		}
	};
	await Promise.all(Array.from({ length: LANES }, runner));
}

/** A spec that serves its own, on two ports no other takes. */
const ownSpec = (name) => {
	const from = base + 7 + 2 * SERVE_THEIR_OWN.indexOf(name);
	return runSpecs([name], 1, {
		GB_E2E_STUB_PORT: String(from),
		GB_E2E_JS_PORT: String(from + 1),
	});
};

/** `cache-tool`, on a slower stand-in of its own. */
async function cacheSpec() {
	const stop = await serve(
		base + 5,
		{ first: 3000, token: 300 },
		{ js: base + 6 },
	);
	await runSpecs(["cache-tool"], 1, servers(base + 5, base + 6));
	stop();
}

/** Everything that needs servers: one set of the examples', every other server in a folder of its own. */
async function onServers(names, tests) {
	const own = names.filter((name) => SERVE_THEIR_OWN.includes(name));
	const specsOnThem = names.filter((name) => ON_THE_EXAMPLES.includes(name));
	const all = servers(base, base + 1, base + 2);
	let stop = () => {};
	const serveExamples = async () => {
		if (!specsOnThem.length && !tests.length) return;
		const stopJs = await serve(base, PACE, { js: base + 1 });
		// a stand-in a language: a test reads the newest request its own stand-in was sent
		const stopPy = await serve(base + 3, PACE, { py: base + 2 });
		stop = () => {
			stopJs();
			stopPy();
		};
	};
	if (LANES < 2) {
		for (const name of own) await ownSpec(name);
		await serveExamples();
		if (specsOnThem.length) await runSpecs(specsOnThem, 1, all);
		if (tests.length) await runTests(tests, all);
		stop();
		if (names.includes("cache-tool")) await cacheSpec();
		return;
	}
	const js = servers(base, base + 1);
	const py = servers(base + 3, undefined, base + 2);
	const placeOf = (name) => {
		const place = WITH_SERVERS.indexOf(name);
		return place < 0 ? WITH_SERVERS.length : place;
	};
	const job = (name, holds, work) => ({
		name,
		holds: [...(WITH_SERVERS.includes(name) ? ["servers"] : []), ...holds],
		work,
	});
	const jobs = [
		...own.map((name) => job(name, [], () => ownSpec(name))),
		...(names.includes("cache-tool") ? [job("cache-tool", [], cacheSpec)] : []),
		...specsOnThem.map((name) =>
			job(name, ["js", "py"], () => runSpecs([name], 1, all)),
		),
		...tests.flatMap((file) => {
			const name = nameOf(file);
			if (TESTS_ALONE.includes(name))
				return [job(name, [], () => runTests([file], all))];
			// once on each language's server, the other's tests skipping there: its end is known after both
			owed.set(file, 2);
			return [
				job(name, ["js"], () => runTests([file], js)),
				job(name, ["py"], () => runTests([file], py)),
			];
		}),
	];
	await serveExamples();
	await inLanes(jobs.toSorted((a, b) => placeOf(a.name) - placeOf(b.name)));
	stop();
}

try {
	for (let port = base; port <= base + 10; port++)
		if (await isHeld(port))
			throw new Error(
				`port ${port} is held by someone else: take another base`,
			);
	const needsServers = (name) =>
		[...ON_THE_EXAMPLES, ...SERVE_THEIR_OWN, "cache-tool"].includes(name);
	const tests = specs.filter(isTest);
	const pages = specs.filter((name) => !isTest(name));
	const alone = () => specsAlone(pages.filter((name) => !needsServers(name)));
	const served = () => onServers(pages.filter(needsServers), tests);
	const all =
		process.env.GBENCH_E2E_BESIDE === "1"
			? Promise.all([alone(), served()])
			: alone().then(served);
	await Promise.race([all, shortOfMemory]);
} catch (error) {
	console.error(error);
	results.push({ passed: 0, failed: 1, skipped: 0 });
} finally {
	isStopping = true;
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
const left = stopLeftovers(mark) + outlived.length;
const sum = (word) =>
	results.reduce((total, each) => total + each[word], 0) +
	[...endOf.values()].filter((end) => end === word).length;
console.log(
	`e2e: ${sum("passed")} passed · ${sum("failed")} failed · ${sum("skipped")} skipped · ${left} left running · logs ${logs}`,
);
process.exit(left || sum("failed") || sum("skipped") || !sum("passed") ? 1 : 0);
