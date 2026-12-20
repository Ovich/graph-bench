// A command of the person's (a version's install or serve) started detached, so it outlives the call that started it,
// its stdout and stderr written to a log. On Windows a detached process has no console, and a command run through cmd
// from it loses its children's output (node or npx under cmd write to a console of their own, `> log` included), so
// there the command runs under a relay: this program again, detached, which runs the command through the shell as its
// own child (a hidden console of cmd's, the log's handles kept) and ends with it. A process tree ended from the relay's
// PID ends the command too.
import { type ChildProcess, spawn } from "node:child_process";
import { closeSync, openSync } from "node:fs";
import { selfCommand } from "./self-command";

/** The hidden verb the relay runs under: `__logged <log> <command>`, in the command's folder. */
export const LOGGED_VERB = "__logged";

/** The relay's body: the command through the shell, its output to `log`; this process ends with the command's code. */
export function runLoggedCommand(log: string, command: string): void {
	const output = openSync(log, "a");
	const child = spawn(command, {
		shell: true,
		stdio: ["ignore", output, output],
		windowsHide: true,
	});
	closeSync(output);
	child.once("error", () => process.exit(1));
	child.once("exit", (code) => process.exit(code ?? 1));
}

/** The command started detached in `cwd` with `env`, its output to `log` (emptied first); its process and PID. */
export function spawnLogged(
	command: string,
	cwd: string,
	log: string,
	env: NodeJS.ProcessEnv,
): { child: ChildProcess; pid: number } {
	closeSync(openSync(log, "w"));
	const child =
		process.platform === "win32"
			? spawnRelayed(command, cwd, log, env)
			: spawnDirect(command, cwd, log, env);
	child.unref();
	if (!child.pid) throw new Error(`${command} did not start`);
	return { child, pid: child.pid };
}

function spawnRelayed(
	command: string,
	cwd: string,
	log: string,
	env: NodeJS.ProcessEnv,
): ChildProcess {
	const [self, ...args] = selfCommand();
	return spawn(self as string, [...args, LOGGED_VERB, log, command], {
		cwd,
		detached: true,
		stdio: "ignore",
		windowsHide: true,
		env,
	});
}

function spawnDirect(
	command: string,
	cwd: string,
	log: string,
	env: NodeJS.ProcessEnv,
): ChildProcess {
	const output = openSync(log, "a");
	try {
		return spawn(command, {
			cwd,
			shell: true,
			detached: true,
			stdio: ["ignore", output, output],
			windowsHide: true,
			env,
		});
	} finally {
		closeSync(output);
	}
}
