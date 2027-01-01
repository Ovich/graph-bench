// node tools/check.mjs [--again] [--since <commit>] [--only <part,part>] [--port <base>] [--workers <n>] [--units <n>]
// The whole check of a checkout, one line a part with its time, then each failed test by name; exits 1 when anything
// failed. How wide each part runs is read from the free memory as it starts, never from the processors: this suite runs
// out of memory first. A part waits for START_MB free, giving up after WAIT_MS; one that leaves the machine less than
// KEEP_MB is stopped with all it started, and begins again once there is room, TRIES times at most.
//   code      lint, types, the unit tests
//   served    the page's specs, then what needs servers, two at a time on one set of them (tools/e2e.mjs)
//   timed     the tests that wait on a blocked instance or time its reads (GBENCH_SLOW), alone: nothing slows them
//   binary    the page and the binary built, then the tests of a binary on it
//   packages  the npm packages made, installed and run
// `--again`: goes on from the last check of this same checkout, nothing changed since: only what was red or not reached.
// What passed then is not run again; a test red at first is named at the end, also when it passed the second time.
// `--since <commit>`: only the unit tests whose imports reach a file changed since it, and the specs and flow tests that
// changed; it says what it left out. Logs: a folder named at the end.
import { spawn, spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { greenIn, progressIn, redFiles, treeName } from "./check-progress.mjs";
import { freeMB, whenShort } from "./free-memory.mjs";
import { git } from "./git.mjs";
import { removeRealKeyFromThisProcess } from "./real-key.mjs";
import { markRun } from "./run-mark.mjs";
import { stopLeftovers } from "./test-leftovers.mjs";

const root = resolve(import.meta.dirname, "..");
/** Free before a part starts, and what is left free for everyone else on the machine. */
const START_MB = 8_000;
const KEEP_MB = 5_500;
const WAIT_MS = 20 * 60_000;
const TRIES = 3;
const ENDS_ITSELF_MS = 45_000;
/** What each costs at its peak, measured on Windows: a unit worker, a browser with its instance. */
const COST_MB = { unit: 1_000, worker: 800 };
const MOST = 4;
/** Test files at a time on the servers: two is what was run whole. */
const LANES = "2";

const { values: asked } = parseArgs({
	options: {
		again: { type: "boolean", default: false },
		since: { type: "string" },
		only: { type: "string" },
		port: { type: "string", default: "2400" },
		workers: { type: "string" },
		units: { type: "string" },
	},
});
removeRealKeyFromThisProcess();
const logs = mkdtempSync(join(tmpdir(), "gbench-check-"));
const startedMs = Date.now();
const mark = markRun();
const parts = [];
const cache = join(root, "node_modules/.cache");
mkdirSync(cache, { recursive: true });
/** What passed, for `--again`; a check of a diff is a part of none, and leaves it as it was. */
const progress = progressIn(
	join(asked.since ? logs : cache, "check.json"),
	treeName(root),
	asked.again,
);
if (asked.again && !progress.isGoingOn)
	console.log("the checkout is not what the last check ran on: from the start");
let leastFreeMB = freeMB();
setInterval(() => {
	leastFreeMB = Math.min(leastFreeMB, freeMB());
}, 1_000).unref();

const within = (value, least, most) =>
	Math.max(least, Math.min(most, Math.floor(value)));
const secondsSince = (from) => Math.round((Date.now() - from) / 1000);
const clock = (seconds) =>
	`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** Waits until enough is free for a part to start. */
async function room(name) {
	const from = Date.now();
	let isSaid = false;
	while (freeMB() < START_MB) {
		if (Date.now() - from > WAIT_MS)
			throw new Error(
				`${name}: ${freeMB()} MB free after ${WAIT_MS / 60_000} minutes, ${START_MB} needed`,
			);
		if (!isSaid) console.log(`${name}: waiting for ${START_MB} MB free`);
		isSaid = true;
		await new Promise((done) => setTimeout(done, 5_000));
	}
	return freeMB() - KEEP_MB;
}

/** The names of the tests a log says failed: `bun test`'s and Playwright's, each once. */
const failedIn = (text) => [
	...new Set(
		text.split(/\r?\n/).flatMap((line) => {
			const unit = /^\(fail\) (.+?)(?: \[[\d.]+ms\])?$/.exec(line)?.[1];
			const spec = /^\s+\d+\) \[chromium\] › (.+?)[ ─]*$/.exec(line)?.[1];
			return unit ?? spec ?? [];
		}),
	),
];

/** What the part under way has running, and whether it was stopped because memory ran short. */
const running = new Set();
let isShort = false;

/** Runs what a part is made of; again from its start, once there is room, when memory ran short under it. */
async function whole(name, runs) {
	for (let attempt = 1; ; attempt++) {
		const spare = await room(name);
		isShort = false;
		const stopWatch = whenShort(KEEP_MB, (free) => {
			isShort = true;
			console.log(`${name}: stopped, ${free} MB free, ${KEEP_MB} to be left`);
			// tools/e2e.mjs stops by itself on the same reading, its servers and their folders with it
			setTimeout(
				() => {
					for (const pid of running) stopTree(pid);
				},
				name === "served" ? ENDS_ITSELF_MS : 0,
			);
		});
		const width = await runs(spare);
		stopWatch();
		if (!isShort) return width;
		stopLeftovers(mark);
		if (attempt === TRIES) {
			console.log(`FAIL ${name}: memory ran short ${TRIES} times`);
			parts.push({ name, isGood: false, log: "see above", failed: [] });
			return width;
		}
	}
}
function stopTree(pid) {
	if (process.platform === "win32")
		spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
			windowsHide: true,
		});
	else
		try {
			process.kill(-pid, "SIGKILL");
		} catch {
			// ended meanwhile
		}
}

/**
 * Runs one command, its output in a log of its own; its line in the summary. Not when it passed already, in the check
 * gone on from or before memory ran short. `learns` reads its log for what a next run may leave out.
 */
async function part(
	name,
	command,
	args,
	environment = {},
	learns = () => ({}),
) {
	const known = progress.of(name) ?? progress.begin(name);
	if (known.isGood) {
		if (!parts.some((each) => each.name === name)) {
			parts.push({ name, isGood: true, failed: [] });
			console.log(`ok   ${name.padEnd(9)}         passed before`);
		}
		return true;
	}
	const from = Date.now();
	const said = [];
	const child = spawn(command, args, {
		cwd: root,
		env: { ...process.env, NO_COLOR: "1", ...environment },
		stdio: ["ignore", "pipe", "pipe"],
		shell: process.platform === "win32" && command !== process.execPath,
		windowsHide: true,
		detached: process.platform !== "win32",
	});
	for (const stream of [child.stdout, child.stderr])
		stream.setEncoding("utf8").on("data", (text) => said.push(text));
	running.add(child.pid);
	const status = await new Promise((done) => {
		child.on("close", done);
		child.on("error", (error) => {
			said.push(String(error));
			done(1);
		});
	});
	running.delete(child.pid);
	const text = said.join("");
	const log = `${name}${++runs > 1 ? `-${runs}` : ""}.log`;
	writeFileSync(join(logs, log), text);
	const isGood = status === 0;
	progress.note(name, { isGood, ...learns(text) });
	// stopped for memory: what it was at says nothing of the code
	if (isShort) return false;
	const count = [
		...text.matchAll(/^(?:Ran (\d+) tests?|e2e: (.+?) · logs)/gm),
	].at(-1);
	const done = { name, isGood, log, failed: failedIn(text) };
	progress.red(name, done.failed);
	parts.push(done);
	console.log(
		`${isGood ? "ok  " : "FAIL"} ${name.padEnd(9)} ${clock(secondsSince(from)).padStart(6)}  ${count ? (count[2] ?? `${count[1]} test${count[1] === "1" ? "" : "s"}`) : ""}`,
	);
	return isGood;
}
let runs = 0;

/** A bench home for one part, removed with the temp folder: short, a version's Python packages stand under it. */
const homeOf = () => ({
	GBENCH_HOME: join(mkdtempSync(join(tmpdir(), "gbc-")), "h"),
	GBENCH_NO_HUB: "1",
	GBENCH_NO_DISCOVER: "1",
});

// "./": a bare word is any path with it in, tests/lab-flow/us3-lab-tools.test.ts for "tools"
const UNIT_FOLDERS = [
	"./apps",
	"./packages",
	"./release",
	"./tests/conventions",
	"./tools",
	"./verifier",
];
const slowTest = (name) => `apps/gbench/src/${name}.slow.test.ts`;
const servedTests = readdirSync(join(root, "tests"))
	.filter((folder) => folder.endsWith("-flow"))
	.flatMap((folder) =>
		readdirSync(join(root, "tests", folder))
			.filter((file) => file.endsWith(".test.ts"))
			.map((file) => `tests/${folder}/${file}`),
	)
	.concat("packages/langgraph/runs/served-examples.test.ts");
const specNames = readdirSync(join(root, "apps/page/e2e"))
	.filter((file) => file.endsWith(".spec.ts"))
	.map((file) => file.replace(/\.spec\.ts$/, ""));

const code = (changedSince) =>
	whole("code", async (spare) => {
		const width = Number(asked.units ?? within(spare / COST_MB.unit, 2, MOST));
		await part("lint", "bunx", ["biome", "check", "."]);
		await part("types", "bun", ["run", "typecheck"]);
		const report = join(logs, "unit.xml");
		const red = progress.of("unit")?.red;
		await part(
			"unit",
			"bun",
			[
				"test",
				"--timeout",
				"30000",
				`--parallel=${width}`,
				"--reporter=junit",
				`--reporter-outfile=${report}`,
				...(red
					? red.map((file) => `./${file}`)
					: [
							// the longest files first, by what they took last time
							`--timings=${join(cache, "unit-seconds.json")}`,
							"--update-timings",
							...(changedSince
								? [`--changed=${changedSince}`, "--pass-with-no-tests"]
								: []),
							...UNIT_FOLDERS,
						]),
			],
			homeOf(),
			// stopped for memory, it has no word on the files it never reached
			(log) =>
				isShort
					? {}
					: {
							red: redFiles(
								existsSync(report) ? readFileSync(report, "utf8") : "",
								log,
							),
						},
		);
		return `${width} unit workers`;
	});

const served = (names) =>
	whole("served", async (spare) => {
		const workers = Number(
			asked.workers ?? within(spare / COST_MB.worker, 2, MOST),
		);
		const seen = join(logs, "served.jsonl");
		const good = progress.of("served")?.good ?? [];
		await part(
			"served",
			process.execPath,
			[
				"tools/e2e.mjs",
				asked.port,
				...names.filter((name) => !good.includes(name)),
			],
			{
				...homeOf(),
				GBENCH_KEEP_MB: String(KEEP_MB),
				GBENCH_E2E_LANES: LANES,
				GBENCH_E2E_WORKERS: String(workers),
				GBENCH_E2E_PROGRESS: seen,
			},
			() => {
				const green = [...new Set([...good, ...greenIn(seen)])];
				// red with no file red, a process left running: which file left it is not known
				return { good: green.length < names.length ? green : [] };
			},
		);
		return `${workers} browser workers`;
	});

const timed = () =>
	whole("timed", async () => {
		const slow = { GBENCH_SLOW: "1" };
		await part("busy", "bun", ["test", slowTest("instance/busy-instance")], {
			...homeOf(),
			...slow,
		});
		await part(
			"timed",
			"bun",
			[
				"test",
				"--timeout",
				"30000",
				slowTest("page/answer-times-live"),
				slowTest("page/answer-times"),
			],
			{ ...homeOf(), ...slow },
		);
	});

/** Unit tests that run on the built binary as well, as CI has them (.github/workflows/ci.yml). */
const ON_THE_BINARY = ["./apps/gbench/src/instance/env-file-isolation.test.ts"];
const binary = () =>
	whole("binary", async () => {
		if (!(await part("build", "bun", ["run", "build"]))) return;
		const built = process.platform === "win32" ? "gbench.exe" : "gbench";
		await part(
			"binary",
			"bun",
			["test", "./tests/compiled-binary", ...ON_THE_BINARY],
			{
				...homeOf(),
				GBENCH_BIN: join(root, "dist", built),
			},
		);
	});

const packages = () =>
	whole("packages", async () => {
		if (await part("pack", "bun", ["run", "pack:npm"]))
			await part("prove", "bun", ["run", "prove:npm"], homeOf());
	});

const PARTS = {
	code: () => code(),
	served: () => served([...specNames, ...servedTests]),
	timed,
	binary,
	packages,
};

/** What each part is made of, by the names their lines have. */
const RUNS = {
	code: ["lint", "types", "unit"],
	served: ["served"],
	timed: ["busy", "timed"],
	binary: ["build", "binary"],
	packages: ["pack", "prove"],
};

/** What changed since a commit, committed or not, new files too. */
function changedFiles(since) {
	const lines = (...args) => {
		const { isDone, output, refusal } = git(root, ...args);
		if (!isDone) throw new Error(refusal);
		return output.split("\n").filter(Boolean);
	};
	return [
		...lines("diff", "--name-only", since),
		...lines("ls-files", "--others", "--exclude-standard"),
	];
}

const widths = [];
if (asked.since) {
	const changed = changedFiles(asked.since);
	widths.push(await code(asked.since));
	const specs = specNames.filter((name) =>
		changed.includes(`apps/page/e2e/${name}.spec.ts`),
	);
	const flows = servedTests.filter((file) => changed.includes(file));
	if (specs.length + flows.length)
		widths.push(await served([...specs, ...flows]));
	console.log(
		`left out: ${specNames.length - specs.length} specs and ${servedTests.length - flows.length} served tests that did not change themselves (what they drive may have: run one with node tools/e2e.mjs ${asked.port} <name>), the tests that wait or time, the binary and the packages`,
	);
} else {
	const names = asked.only?.split(",") ?? Object.keys(PARTS);
	for (const name of names)
		if (!PARTS[name])
			throw new Error(
				`no part "${name}": one of ${Object.keys(PARTS).join(", ")}`,
			);
	for (const name of names) for (const each of RUNS[name]) progress.begin(each);
	for (const name of names) widths.push(await PARTS[name]());
}

const failed = parts.filter((each) => !each.isGood);
console.log(
	`\n${failed.length ? "FAILED" : "passed"} in ${clock(secondsSince(startedMs))} · ${[...widths.filter(Boolean), `least free ${leastFreeMB} MB`].join(" · ")} · logs ${logs}`,
);
for (const { name, log, failed: tests } of failed) {
	console.log(`${name}: ${log}`);
	for (const test of tests) console.log(`  ${test}`);
}
for (const { name, isGood } of parts)
	if (isGood && progress.of(name).wasRed.length)
		console.log(
			`${name}: red at first, passed when run again:\n  ${progress.of(name).wasRed.join("\n  ")}`,
		);
if (failed.length && !asked.since)
	console.log("only what is red or not reached: node tools/check.mjs --again");
process.exit(failed.length ? 1 : 0);
