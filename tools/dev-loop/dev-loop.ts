// `bun run dev:loop [<ref>]`: the bench from live source on a git ref, for a client agent (dev tooling, never shipped).
// Sets up or updates a detached worktree at ~/.graph-bench-dev/src, writes the shims, prints what a client uses.
// It never stops an instance: the shim sets GBENCH_BUILD, and the dev CLI replaces an instance or hub of another build.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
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

function loop(repo: string, home: string, refArg: string | undefined): void {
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
	console.log(shim);
	console.log(
		`Use ${shim} instead of npx -y graph-bench@x; no --stop needed: it replaces a running instance or hub of another build by itself.`,
	);
}

if (import.meta.main) {
	try {
		loop(resolve(import.meta.dir, "..", ".."), homedir(), process.argv[2]);
	} catch (e) {
		console.error(String(e instanceof Error ? e.message : e));
		process.exit(1);
	}
}
