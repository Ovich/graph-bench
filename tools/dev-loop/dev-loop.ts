// `bun run dev:loop [<ref>]`: the bench from live source on a git ref, for a client agent (dev tooling, never shipped).
// Sets up or updates a detached worktree at ~/.graph-bench-dev/src, writes the shims, prints what a client uses.
// The shim sets GBENCH_BUILD, and the dev CLI replaces an instance or hub of another build; an instance of an older dev build
// that was running is started again on the new one at once, so the human's open page answers again without a command.
import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { git, gitEnvironment } from "../../apps/gbench/src/lib/git";
import { processIsAlive } from "../../apps/gbench/src/lib/process-alive";
import { commandLineOf } from "../../apps/gbench/src/lib/process-tree";

export const devHome = (home: string) => join(home, ".graph-bench-dev");

/** The shims' file names and contents: each runs the gbench entry from source with all arguments. */
export function shims(src: string, build = ""): Record<string, string> {
	const main = join(src, "apps", "gbench", "src", "main.ts");
	// --no-env-file: the project's .env is its server's, never gbench's, which starts servers of its own
	// fix-group-config-show: the build the shim runs, so a CLI never joins an instance started from older source
	return {
		"gbench-dev.cmd": `@echo off\r\nset GBENCH_BUILD=${build}\r\nbun --no-env-file "${main}" %*\r\n`,
		// .cmd splits an argument at an `&` (cmd.exe parses %*); PowerShell prefers .ps1 and Git Bash the sh shim, so they never reach it
		"gbench-dev.ps1": `$env:GBENCH_BUILD = "${build}"\r\n& bun --no-env-file "${main}" @($args | ForEach-Object { $_ -replace '"', '\\"' })\r\nexit $LASTEXITCODE\r\n`,
		"gbench-dev": `#!/bin/sh\nGBENCH_BUILD=${build} exec bun --no-env-file "${main}" "$@"\n`,
	};
}

export type State = { ref: string; sha: string };

export function writeState(home: string, state: State): void {
	writeFileSync(
		join(devHome(home), "state.json"),
		`${JSON.stringify(state, null, 2)}\n`,
	);
}

export function readState(home: string): State | undefined {
	try {
		return JSON.parse(
			readFileSync(join(devHome(home), "state.json"), "utf8"),
		) as State;
	} catch {
		return undefined;
	}
}

/** git's output in `folder`, its refusal thrown. */
function gitIn(folder: string, ...args: string[]): string {
	const { isDone, output, refusal } = git(folder, ...args);
	if (!isDone) throw new Error(`git ${args.join(" ")} failed: ${refusal}`);
	return output.trim();
}

function run(cmd: string[], cwd: string): string {
	const r = spawnSync(cmd[0] as string, cmd.slice(1), {
		cwd,
		// an install may run git: an inherited GIT_DIR would act on another repository (T35)
		env: gitEnvironment(),
		encoding: "utf8",
		windowsHide: true,
	});
	if (r.status !== 0)
		throw new Error(`${cmd.join(" ")} failed: ${r.stderr || r.error}`);
	return r.stdout.trim();
}

/** The dev CLI's refusal to replace an instance with a line under way (`InstanceSending`): left, nothing cut. */
const STILL_SENDING = "is still sending for";

/** The heads of an instance not started again (V1-6): the line says what happened, never "started again". */
const LEFT = "left on its build:";
const NOT_BACK = "not started again:";

/** Why the dev CLI left an instance on its build, from what it said: a line still under way there; none when it did not. */
export function leftSendingWhy(said: string): string | undefined {
	return said
		.split("\n")
		.find((line) => line.includes(STILL_SENDING))
		?.trim();
}

/** What the dev CLI's `record` said, as `spawnSync` gives it back. */
type CliSaid = {
	status: number | null;
	stdout: string;
	stderr: string;
	error?: Error;
};

/** The start awaited of the replacing CLI: the build it must answer on, how long, the record's secret never said, the build it replaces. */
type AwaitedStart = {
	build: string;
	waitMs: number;
	secret: string;
	previousBuild?: string;
};

/** The dev CLI's refusal to replace an instance it could not stop (`notEndedWords`): its pid, then why and what to do. */
const WOULD_NOT_STOP = /could not stop pid (\d+): (.*)/;

/**
 * Why an instance did not come back, from what the dev CLI said: the previous instance that would not stop (its pid,
 * build and what to do next), else the CLI's exit and its last line, else no answer within the wait. The record's
 * secret is never said.
 */
export function notBackWhy(said: CliSaid, awaited: AwaitedStart): string {
	const lastLineOf = (text: string) =>
		text
			.split("\n")
			.map((line) => line.trim())
			.filter(Boolean)
			.at(-1);
	const unsecret = (line: string) =>
		awaited.secret ? line.replaceAll(awaited.secret, "…") : line;
	const refusal = `${said.stdout}\n${said.stderr}`.match(WOULD_NOT_STOP);
	if (refusal)
		return `the previous instance would not stop: pid ${refusal[1]} on build ${awaited.previousBuild ?? "unknown"} · ${unsecret((refusal[2] as string).trim())}`;
	if (said.error) return `did not come back: ${unsecret(said.error.message)}`;
	if (said.status !== 0) {
		const lastLine = lastLineOf(said.stderr) ?? lastLineOf(said.stdout);
		return `did not come back: exit ${said.status}${lastLine ? ` · ${unsecret(lastLine)}` : ""}`;
	}
	return `did not come back: no answer on ${awaited.build} within ${awaited.waitMs / 1000} s`;
}

/**
 * Each instance of the bench home that was left running and does not run `build`, started again on it: the dev CLI, run
 * once in its folder with a verb that only reads, replaces it on the same port where that is free. A slow one (busy
 * sending) or one whose process died with the old source under it (its page is bundled from that source) is started
 * again too; one stopped on purpose (no pid), or that runs a release, is left. Each is checked to answer on `build`
 * after, tried twice. One with a line under way is never replaced: the CLI refuses, and it is said with its checkouts.
 * One that did not come back is said with why (`notBackWhy`). The wait covers a first start after a rebuild: the CLI's
 * `record` returns once the new instance answers (a cold start measured at about 1.3 s), so it is not what fails.
 * Returns the folders started again, and those left sending or that did not come back, each headed by what happened.
 */
export async function restartedOn(
	benchHome: string,
	main: string,
	build: string,
	running = liveInstances(benchHome),
	waitMs = 15_000,
): Promise<string[]> {
	const restarted: string[] = [];
	for (const path of running) {
		const record = JSON.parse(readFileSync(path, "utf8"));
		if (!record.pid) continue;
		const ping = await instancePing(record, 10_000);
		if (ping?.build === build) continue;
		// a release has no build: never ours to replace
		if (ping && !ping.build) continue;
		let back = false;
		let leftWhy: string | undefined;
		let lastSaid: CliSaid | undefined;
		for (let tries = 0; tries < 2 && !back && !leftWhy; tries++) {
			const replacing = spawnSync("bun", ["--no-env-file", main, "record"], {
				// the checkout it was started from; the project's folder may be in the main checkout only by name
				cwd: existsSync(record.checkout ?? "")
					? record.checkout
					: record.folder,
				env: { ...process.env, GBENCH_BUILD: build },
				encoding: "utf8",
				windowsHide: true,
			});
			lastSaid = replacing;
			leftWhy = leftSendingWhy(`${replacing.stdout}\n${replacing.stderr}`);
			back = !leftWhy && (await answersOn(path, build, waitMs));
		}
		restarted.push(
			leftWhy
				? `${LEFT} ${record.folder} (${leftWhy})`
				: back
					? record.folder
					: `${NOT_BACK} ${record.folder} (${notBackWhy(lastSaid as CliSaid, { build, waitMs, secret: record.secret, previousBuild: ping?.build })})`,
		);
	}
	if (await hubReplaced(benchHome, main, build)) restarted.push("the index");
	return restarted;
}

/**
 * The records of the instances whose process lives now: read before the source changes, so one that dies with the old
 * source under it is still started again. One whose process had ended before (a stop, a restart of the machine) is left.
 */
export function liveInstances(benchHome: string): string[] {
	const folder = join(benchHome, "instances");
	if (!existsSync(folder)) return [];
	return readdirSync(folder)
		.filter((name) => name.endsWith(".json"))
		.map((name) => join(folder, name))
		.filter((path) => {
			const { pid, folder } = JSON.parse(readFileSync(path, "utf8"));
			// the system gives an ended bench's pid to another program: its command line says whether it is still this one
			const runs = pid && processIsAlive(pid) ? commandLineOf(pid) : null;
			return Boolean(
				runs?.includes("__serve-instance") && runs.includes(folder),
			);
		});
}

type InstancePing = { build?: string };
async function instancePing(
	record: { port: number; secret: string },
	timeoutMs: number,
): Promise<InstancePing | undefined> {
	return fetch(`http://127.0.0.1:${record.port}/_instance/ping`, {
		headers: { authorization: `Bearer ${record.secret}` },
		signal: AbortSignal.timeout(timeoutMs),
	})
		.then((answer) => (answer.ok ? answer.json() : undefined))
		.catch(() => undefined);
}

/** The instance its record names now answers on `build`, read afresh each time (the start rewrites the record). */
async function answersOn(path: string, build: string, waitMs: number) {
	for (const until = performance.now() + waitMs; performance.now() < until; ) {
		const record = existsSync(path)
			? JSON.parse(readFileSync(path, "utf8"))
			: undefined;
		if (record?.pid && (await instancePing(record, 2_000))?.build === build)
			return true;
		await Bun.sleep(250);
	}
	return false;
}

/**
 * The index runs another build: it would open an ended project on its own build, not the installed one. Stopped, and the
 * new build's started on its port, as the CLI starts it. None that was not running is started.
 */
async function hubReplaced(benchHome: string, main: string, build: string) {
	const path = join(benchHome, "hub.json");
	if (!existsSync(path)) return false;
	const { port } = JSON.parse(readFileSync(path, "utf8"));
	const ping = (route: string, method = "GET") =>
		fetch(`http://127.0.0.1:${port}${route}`, {
			method,
			headers: { "content-type": "application/json" },
			signal: AbortSignal.timeout(2_000),
		})
			.then((answer) => answer.json())
			.catch(() => undefined);
	const running = await ping("/_hub/ping");
	if (!running || running.build === build) return false;
	await ping("/_hub/stop", "POST");
	for (let tries = 0; tries < 40 && (await ping("/_hub/ping")); tries++)
		await Bun.sleep(250);
	spawnSync("bun", [main, "__launch", "__serve-hub", String(port)], {
		env: { ...process.env, GBENCH_BUILD: build },
		windowsHide: true,
	});
	for (let tries = 0; tries < 40; tries++) {
		if ((await ping("/_hub/ping"))?.build === build) return true;
		await Bun.sleep(250);
	}
	return false;
}

async function loop(
	repo: string,
	home: string,
	refArg: string | undefined,
): Promise<void> {
	const dir = devHome(home);
	const src = join(dir, "src");
	const bin = join(dir, "bin");
	const ref = refArg ?? readState(home)?.ref ?? "origin/main";
	mkdirSync(bin, { recursive: true });
	gitIn(repo, "fetch", "origin");
	const benchHome = process.env.GBENCH_HOME || join(home, ".graph-bench");
	// before the source changes under them
	const running = liveInstances(benchHome);
	let install = false;
	if (existsSync(join(src, ".git"))) {
		const old = gitIn(src, "rev-parse", "HEAD");
		const oldLock = gitIn(src, "rev-parse", "HEAD:bun.lock");
		gitIn(src, "checkout", "--detach", ref);
		install = gitIn(src, "rev-parse", "HEAD:bun.lock") !== oldLock;
		const log = gitIn(src, "log", "--oneline", `${old}..HEAD`);
		console.log(log ? `changed:\n${log}` : "no change");
	} else {
		gitIn(repo, "worktree", "add", "--detach", src, ref);
		install = true;
	}
	if (install) run(["bun", "install"], src);
	const sha = gitIn(src, "rev-parse", "HEAD");
	const subject = gitIn(src, "log", "-1", "--format=%s");
	for (const [name, text] of Object.entries(shims(src, sha.slice(0, 12))))
		writeFileSync(join(bin, name), text, { mode: 0o755 });
	writeState(home, { ref, sha });
	const shim = join(
		bin,
		process.platform === "win32" ? "gbench-dev.cmd" : "gbench-dev",
	);
	console.log(`${sha.slice(0, 7)} ${subject}  (${ref})`);
	const main = join(src, "apps", "gbench", "src", "main.ts");
	for (const folder of await restartedOn(
		benchHome,
		main,
		sha.slice(0, 12),
		running,
	))
		console.log(
			folder.startsWith(LEFT) || folder.startsWith(NOT_BACK)
				? folder
				: `started again on ${sha.slice(0, 7)}: ${folder}`,
		);
	console.log(shim);
	console.log(
		`Use ${shim} instead of npx -y graph-bench@x; no --stop needed: it replaces a running instance or hub of another build by itself.`,
	);
}

if (import.meta.main) {
	try {
		await loop(
			resolve(import.meta.dir, "..", ".."),
			homedir(),
			process.argv[2],
		);
	} catch (e) {
		console.error(String(e instanceof Error ? e.message : e));
		process.exit(1);
	}
}
