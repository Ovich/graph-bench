// A command of the person's (a version's install or serve) started detached, so it outlives the call that started it,
// its stdout and stderr written to a log. On Windows a detached process has no console, and a command run through cmd
// from it loses its children's output (node or npx under cmd write to a console of their own, `> log` included), so
// there the command runs under a relay: this program again, detached, which runs the command through the shell as its
// own child (a hidden console of cmd's, the log's handles kept) and ends with it. A process tree ended from the relay's
// PID ends the command too.
import { type ChildProcess, spawn } from "node:child_process";
import {
	appendFileSync,
	closeSync,
	existsSync,
	openSync,
	readFileSync,
	renameSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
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

/** The command started detached in `cwd` with `env`, its output to `log` (a new one, under a line saying when and what; the last few before it kept); its process and PID. */
/** How many earlier logs of a command are kept beside its newest: `<name>.1.log` the one before. */
const EARLIER_KEPT = 3;
/** A log past this is cut to its end before it is kept: what failed last is at the end. */
const KEPT_MOST_BYTES = 2_000_000;

/** The log of the start before kept as `<name>.1.log`, those before it moved down, the oldest dropped. */
export function keepEarlier(log: string): void {
	if (!existsSync(log)) return;
	const nth = (n: number) => log.replace(/(\.log)?$/, `.${n}$1`);
	rmSync(nth(EARLIER_KEPT), { force: true });
	for (let n = EARLIER_KEPT - 1; n >= 1; n--)
		if (existsSync(nth(n))) renameSync(nth(n), nth(n + 1));
	const { size } = statSync(log);
	if (size <= KEPT_MOST_BYTES) renameSync(log, nth(1));
	else {
		const text = readFileSync(log);
		writeFileSync(nth(1), text.subarray(size - KEPT_MOST_BYTES));
		rmSync(log, { force: true });
	}
}

/** A log appended to for as long as its writer lives (the instance's): past the bound, kept as `<name>.1.log` as a start's is. */
export function appendRotated(log: string, text: string): void {
	try {
		if (statSync(log).size >= KEPT_MOST_BYTES) keepEarlier(log);
	} catch {
		// no log yet
	}
	appendFileSync(log, text);
}

export function spawnLogged(
	command: string,
	cwd: string,
	log: string,
	env: NodeJS.ProcessEnv,
): { child: ChildProcess; pid: number } {
	keepEarlier(log);
	writeFileSync(log, `# ${new Date().toISOString()} ${command}\n`);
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
