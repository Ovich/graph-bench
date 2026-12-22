// What up, restart, health and down share about the prepared environment: its gbench in either project, the ports it
// serves, a process's life. Dev tooling, never in the npm package.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { EnvJson, PreparedEnv } from "./env-json";

export const repoOf = () => join(import.meta.dir, "..", "..");

/** The shell's environment less every key: nothing the env runs may read a real one. */
export function keylessShell(): Record<string, string | undefined> {
	const {
		ANTHROPIC_API_KEY: _key,
		GBENCH_ANTHROPIC_API_KEY: _benchKey,
		GBENCH_HOME: _home,
		...shell
	} = process.env;
	return shell;
}

/** One `gbench` in a project of the env: its exit and what it said. */
export function gbenchIn(
	prepared: PreparedEnv,
	project: keyof PreparedEnv["projects"],
	args: string[],
) {
	const run = Bun.spawnSync(
		[
			process.execPath,
			"--no-env-file",
			join(prepared.checkout, "apps", "gbench", "src", "main.ts"),
			...args,
		],
		{
			cwd: prepared.projects[project],
			env: { ...keylessShell(), ...prepared.shellEnv },
			windowsHide: true,
		},
	);
	return {
		code: run.exitCode,
		out: `${run.stdout.toString()}${run.stderr.toString()}`,
	};
}

export const answers = (url: string) =>
	fetch(url, { signal: AbortSignal.timeout(3000) })
		.then(() => true)
		.catch(() => false);

/** Whether `pid` still runs: a stopped one its parent has not yet reaped (a zombie, POSIX) runs no more. */
export const isAlive = (pid: number) => {
	try {
		process.kill(pid, 0);
	} catch {
		return false;
	}
	return !isZombie(pid);
};

/** On Linux /proc says the state; elsewhere on POSIX `ps` does; Windows has none. */
function isZombie(pid: number): boolean {
	if (process.platform === "win32") return false;
	const state =
		process.platform === "linux"
			? (/.*\)\s+(\S)/s.exec(procStat(pid))?.[1] ?? "")
			: Bun.spawnSync(["ps", "-o", "stat=", "-p", String(pid)], {
					windowsHide: true,
				})
					.stdout.toString()
					.trim();
	return state.startsWith("Z");
}

function procStat(pid: number): string {
	try {
		return readFileSync(`/proc/${pid}/stat`, "utf8");
	} catch {
		return "";
	}
}

/** The page address a `gbench` line printed. */
export const pageIn = (out: string) =>
	/http:\/\/(?:localhost|127\.0\.0\.1):\d+\//.exec(out)?.[0] ?? "";

/** The project a fixture lives in: the JS stack's for its graphs and experiments, else the Python example's. */
export const projectOfFixture = (address: string): "py" | "js" =>
	/^exp:|^[\w-]+_js\b/.test(address) ? "js" : "py";

/** The env's prepared part, or why it has none. */
export function preparedOf(env: EnvJson): PreparedEnv {
	if (env.kind !== "prepared" || !env.prepared)
		throw new Error(
			`this env.json is ${env.kind}: these scripts serve a prepared one`,
		);
	return env.prepared;
}

/** The value of `--<name>` in the arguments. */
export function flagOf(argv: string[], name: string): string | undefined {
	const at = argv.indexOf(`--${name}`);
	return at < 0 ? undefined : argv[at + 1];
}
