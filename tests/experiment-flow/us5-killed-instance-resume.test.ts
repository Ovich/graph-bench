// C3-3: a try whose bench is killed mid-replay goes on in the next bench as the same line typed again (the client's
// exp:4): its version's server, left running by the killed bench, is taken over (stopped, started anew), never reused or
// joined; the replays kept stay counted, those cut off are sent again, and every log a line names is the file there.
// Each server's first schemas read holds its loop 9 s, as the client's compiled its graph's types. intake_js from the JS
// example on the stand-in, scratch home, no key, $0.
import { afterAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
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
import { runIntakeApp } from "../../apps/gbench/capture/capture-harness";
import { Calls } from "../../apps/gbench/src/calls";
import { git } from "../../apps/gbench/src/lib/git-fixture";
import { processIsAlive } from "../../apps/gbench/src/lib/process-alive";
import { processTable } from "../../apps/gbench/src/lib/process-table";
import { Records } from "../../apps/gbench/src/records";
import { Runs } from "../../apps/gbench/src/runs";
import { mainScript } from "../regression-flow/regression-session";

const repository = resolve(import.meta.dir, "../..");
const stub = process.env.GBENCH_STUB;
const scratch = mkdtempSync(join(tmpdir(), "gb-"));
const home = join(scratch, "h");
const folder = join(scratch, "app");
const homeBefore = process.env.GBENCH_HOME;

afterAll(() => {
	if (homeBefore === undefined) delete process.env.GBENCH_HOME;
	else process.env.GBENCH_HOME = homeBefore;
});

/** Loaded by every process of a version's server: its first `/schemas` read holds its whole loop 9 s. */
const SLOW_FIRST_SCHEMAS = `import http from "node:http";
let isFirst = true;
const emit = http.Server.prototype.emit;
http.Server.prototype.emit = function (event, request, ...rest) {
	if (event === "request" && isFirst && /\\/schemas/.test(request.url ?? "")) {
		isFirst = false;
		const until = Date.now() + 9000;
		while (Date.now() < until);
	}
	return emit.call(this, event, request, ...rest);
};
`;

/** The JS example as a project of its own, its intake_js invocations kept: one case (H-1: they differ only in writes no run reads). */
async function projectWithKeptIntakes(): Promise<void> {
	mkdirSync(folder);
	git(
		repository,
		"archive",
		"-o",
		join(scratch, "app.tar"),
		"HEAD:examples/js-graph",
	);
	spawnSync("tar", ["-xf", "app.tar", "-C", "app"], {
		cwd: scratch,
		windowsHide: true,
	});
	// one replay at a time: the bench is killed with one in flight and the rest still to send
	writeFileSync(
		join(folder, "gbench.json"),
		JSON.stringify({ replay: { "at once": 1 } }),
	);
	writeFileSync(join(folder, "slow-schemas.mjs"), SLOW_FIRST_SCHEMAS);
	writeFileSync(
		join(folder, ".env"),
		"NODE_OPTIONS=--import ./slow-schemas.mjs\n",
	);
	git(folder, "init", "-q", "-b", "main");
	git(folder, "add", ".");
	git(folder, "add", "-f", ".env");
	git(folder, "commit", "-qm", "the example");
	process.env.GBENCH_HOME = home;
	const records = Records.open(folder, { clock: () => new Date() });
	try {
		records.recordings.start();
		const app = await runIntakeApp(stub as string, ["invocations=6"]);
		expect(app.exitCode).toBe(0);
		const kept = records.project.captureFolder;
		mkdirSync(kept, { recursive: true });
		writeFileSync(
			join(kept, "1.jsonl"),
			`${app.lines.map((line) => JSON.stringify(line)).join("\n")}\n`,
		);
		Calls.captured.readNow(records, {
			folder: kept,
			isGone: () => true,
			rootsClosed: (closings: Parameters<typeof Runs.closeEntryRuns>[1]) =>
				Runs.closeEntryRuns(records, closings),
			keptEntry: (invoke: Parameters<typeof Runs.keepEntry>[2]) =>
				Runs.keepEntry(records, folder, invoke),
		});
	} finally {
		records.close();
	}
}

const {
	ANTHROPIC_API_KEY: _key,
	GBENCH_ANTHROPIC_API_KEY: _benchKey,
	GBENCH_ANTHROPIC_BASE_URL: _benchBase,
	...inherited
} = process.env;
const env = {
	...inherited,
	GBENCH_HOME: home,
	GBENCH_NO_HUB: "1",
	GBENCH_NO_DISCOVER: "1",
	GBENCH_NO_UPDATE_CHECK: "1",
	NO_COLOR: "1",
	COLUMNS: "200",
	// the version servers' model calls go to the stand-in; a placeholder, never a key
	ANTHROPIC_BASE_URL: stub,
	ANTHROPIC_API_KEY: "stub-not-a-key",
	LANGSMITH_TRACING: "false",
};

async function gbench(
	...args: string[]
): Promise<{ code: number; out: string }> {
	const verb = Bun.spawn(["bun", "--no-env-file", mainScript, ...args], {
		cwd: folder,
		windowsHide: true,
		env,
		timeout: 600_000,
		stdout: "pipe",
		stderr: "pipe",
	});
	const [out, err, code] = await Promise.all([
		new Response(verb.stdout).text(),
		new Response(verb.stderr).text(),
		verb.exited,
	]);
	return { code, out: `${out}${err}` };
}

/** The PID the folder's bench recorded. */
const benchPid = (): number => {
	const instances = join(home, "instances");
	const [file] = readdirSync(instances).filter((name) =>
		/^[0-9a-f]+\.json$/.test(name),
	);
	return JSON.parse(readFileSync(join(instances, file as string), "utf8"))
		.pid as number;
};

/** Every absolute `.log` path a line names. */
const logPathsIn = (text: string): string[] =>
	text.match(/(?:[A-Za-z]:\\|\/)[^\s;'"]*?\.log\b/g) ?? [];

test.skipIf(!stub)(
	stub
		? "a try whose bench was killed mid-replay goes on in the next: its server taken over, kept replays counted, cut ones sent again, every log named there"
		: "skipped: GBENCH_STUB unset",
	async () => {
		await projectWithKeptIntakes();
		await gbench("start", "intake_js", "Profiles true to documents");
		const file = join(folder, "experiments", "intake_js.yaml");
		writeFileSync(
			file,
			readFileSync(file, "utf8")
				.replace(
					'"<fill: what the person wants to see, in five words at most>"',
					"Profiles that say only what the documents say",
				)
				.replace(
					'"<fill: a name>": "<fill: which of two is better, a criterion in plain words>"',
					"true to the documents: Which profile says only what its documents say?",
				)
				// each of the runs kept fills a case
				.replace(
					/ {2}cases: .*\n.*\n/,
					`  cases:\n${[1, 2, 3, 4, 5, 6].map((n) => `    intake-${n}: { shows: "intake ${n}", run: intake_js/r${n} }\n`).join("")}`,
				),
		);
		const said: string[] = [];
		try {
			await gbench("budget", "1", "--ok", "the stand-in, nothing paid");
			const started = await gbench(
				"start",
				"experiments/intake_js.yaml",
				"--wait",
				"5",
			);
			expect(started.out).toContain("exp:1 opened");
			const work = join(scratch, "work");
			git(folder, "worktree", "add", "-q", work, "-b", "work", "HEAD");
			const graphFile = join(work, "src", "intake", "graph.ts");
			writeFileSync(
				graphFile,
				`${readFileSync(graphFile, "utf8")}\n// a version\n`,
			);
			git(
				work,
				"-c",
				"user.name=t",
				"-c",
				"user.email=t@t",
				"commit",
				"-qam",
				"a version",
			);
			// 12 a case, one case (H-1: the invocations differ only in writes no run reads): the original's first, then v1's 12
			const tryLine = [
				"try",
				work,
				"--cases",
				"1",
				"--replays",
				"12",
				"--wait",
				"8",
			];
			const cut = gbench(...tryLine);
			let v1In = 0;
			for (let tick = 0; tick < 300 && v1In < 4; tick++) {
				await Bun.sleep(1_000);
				const shown = (await gbench("show")).out;
				said.push(shown);
				v1In = Number(/now: replaying v1 · (\d+) of/.exec(shown)?.[1] ?? 0);
			}
			expect(v1In).toBeGreaterThanOrEqual(4);
			// the bench's process alone, as the client's was: its version server left running, its replay mid-run
			const killed = benchPid();
			const leftRunning = processTable()
				.filter((row) => row.ppid === killed)
				.map((row) => row.pid);
			process.kill(killed, "SIGKILL");
			said.push((await cut).out);
			const again = await gbench(...tryLine);
			said.push(again.out);
			const shown = await gbench("show");
			said.push(shown.out);
			expect(again.code).toBe(0);
			expect(again.out).not.toContain("joins it");
			// what came in before the kill counted, never sent again
			const fromEarlier = Number(
				/(\d+) in from an earlier line/.exec(again.out)?.[1] ?? 0,
			);
			expect(fromEarlier).toBeGreaterThanOrEqual(v1In);
			expect(shown.out).toContain("24 replays");
			expect(shown.out).toContain("v1 replays · done");
			// S20.2: the server the killed bench left running, its replay mid-run, is ended as the next one starts, never reused
			expect(leftRunning.length).toBeGreaterThan(0);
			expect(leftRunning.filter((pid) => processIsAlive(pid))).toEqual([]);
			// every log a line names is the file its server writes
			for (const log of said.flatMap(logPathsIn))
				expect(existsSync(log)).toBe(true);
		} catch (error) {
			console.log(said.join("\n----\n"));
			throw error;
		} finally {
			await gbench("--stop");
		}
	},
	900_000,
);
