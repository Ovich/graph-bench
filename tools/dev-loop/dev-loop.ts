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

export const devHome = (home: string) => join(home, ".graph-bench-dev");

/** The shims' file names and contents: each runs the gbench entry from source with all arguments. */
export function shims(src: string, build = ""): Record<string, string> {
	const main = join(src, "apps", "gbench", "src", "main.ts");
	// fix-group-config-show: the build the shim runs, so a CLI never joins an instance started from older source
	return {
		"gbench-dev.cmd": `@echo off\r\nset GBENCH_BUILD=${build}\r\nbun "${main}" %*\r\n`,
		// .cmd splits an argument at an `&` (cmd.exe parses %*); PowerShell prefers .ps1 and Git Bash the sh shim, so they never reach it
		"gbench-dev.ps1": `$env:GBENCH_BUILD = "${build}"\r\n& bun "${main}" @($args | ForEach-Object { $_ -replace '"', '\\"' })\r\nexit $LASTEXITCODE\r\n`,
		"gbench-dev": `#!/bin/sh\nGBENCH_BUILD=${build} exec bun "${main}" "$@"\n`,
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

function run(cmd: string[], cwd: string): string {
	const r = spawnSync(cmd[0] as string, cmd.slice(1), {
		cwd,
		encoding: "utf8",
		windowsHide: true,
	});
	if (r.status !== 0)
		throw new Error(`${cmd.join(" ")} failed: ${r.stderr || r.error}`);
	return r.stdout.trim();
}

/**
 * Each instance of the bench home that runs a dev build other than `build`, started again on it: the dev CLI, run once in
 * its folder with a verb that only reads, replaces it on the same port where that is free. One that was not running, or
 * runs a release, is left as it is. Returns the folders.
 */
export async function restartedOn(
	benchHome: string,
	main: string,
	build: string,
): Promise<string[]> {
	const folder = join(benchHome, "instances");
	const records = existsSync(folder)
		? readdirSync(folder).filter((name) => name.endsWith(".json"))
		: [];
	const restarted: string[] = [];
	for (const name of records) {
		const record = JSON.parse(readFileSync(join(folder, name), "utf8"));
		if (!record.pid) continue;
		const ping = await fetch(`http://127.0.0.1:${record.port}/_instance/ping`, {
			headers: { authorization: `Bearer ${record.secret}` },
			signal: AbortSignal.timeout(2_000),
		})
			.then((answer) => (answer.ok ? answer.json() : undefined))
			.catch(() => undefined);
		if (!ping?.build || ping.build === build) continue;
		spawnSync("bun", [main, "experiment", "--list"], {
			cwd: record.folder,
			env: { ...process.env, GBENCH_BUILD: build },
			windowsHide: true,
		});
		restarted.push(record.folder);
	}
	if (await hubReplaced(benchHome, main, build)) restarted.push("the index");
	return restarted;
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
	run(["git", "fetch", "origin"], repo);
	let install = false;
	if (existsSync(join(src, ".git"))) {
		const old = run(["git", "rev-parse", "HEAD"], src);
		const oldLock = run(["git", "rev-parse", "HEAD:bun.lock"], src);
		run(["git", "checkout", "--detach", ref], src);
		install = run(["git", "rev-parse", "HEAD:bun.lock"], src) !== oldLock;
		const log = run(["git", "log", "--oneline", `${old}..HEAD`], src);
		console.log(log ? `changed:\n${log}` : "no change");
	} else {
		run(["git", "worktree", "add", "--detach", src, ref], repo);
		install = true;
	}
	if (install) run(["bun", "install"], src);
	const sha = run(["git", "rev-parse", "HEAD"], src);
	const subject = run(["git", "log", "-1", "--format=%s"], src);
	for (const [name, text] of Object.entries(shims(src, sha.slice(0, 12))))
		writeFileSync(join(bin, name), text, { mode: 0o755 });
	writeState(home, { ref, sha });
	const shim = join(
		bin,
		process.platform === "win32" ? "gbench-dev.cmd" : "gbench-dev",
	);
	console.log(`${sha.slice(0, 7)} ${subject}  (${ref})`);
	const main = join(src, "apps", "gbench", "src", "main.ts");
	const benchHome = process.env.GBENCH_HOME || join(home, ".graph-bench");
	for (const folder of await restartedOn(benchHome, main, sha.slice(0, 12)))
		console.log(`started again on ${sha.slice(0, 7)}: ${folder}`);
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
