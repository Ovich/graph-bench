// node tools/test-leftovers.mjs <command…>   e.g. node tools/test-leftovers.mjs bun test
// Runs the command, then lists the processes it left behind: those that carry the run's mark in their environment
// (tools/run-mark.mjs), a detached instance too, never by the checkout they name: others may work in it. Each is printed,
// then stopped by its PID; exits 1 when any was left, else with the command's own exit. tools/e2e.mjs runs the same check
// after its stacks. And the shared repository must be as the run found it (T35): `core.bare` and what the main checkout's
// HEAD points at, else the run fails naming what changed. The command runs without an inherited GIT_DIR (`git bisect run`
// sets one).
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { git, gitEnvironment } from "./git.mjs";
import { processTable } from "./process-table.mjs";
import { markedPids, markRun } from "./run-mark.mjs";

const root = resolve(import.meta.dirname, "..");
/** Ends with the process it was made for, by itself. */
const CONSOLE_HOST = /\bconhost\.exe\b/i;

/**
 * The processes of `table` (tools/process-table.mjs's rows) that a run started, by the pids that carry its mark
 * (tools/run-mark.mjs); never `runPid`, which marked its own environment, nor its ancestors (T43).
 */
export function leftoversIn(table, marked, runPid) {
	const parentOf = new Map(table.map(({ pid, ppid }) => [pid, ppid]));
	const ancestors = new Set();
	for (let at = runPid; parentOf.has(at) && !ancestors.has(at); ) {
		ancestors.add(at);
		at = parentOf.get(at);
	}
	return table.filter(
		({ pid, command }) =>
			marked.has(pid) && !ancestors.has(pid) && !CONSOLE_HOST.test(command),
	);
}

/** The shared repository of `folder` as a run must leave it: its `core.bare`, and its main checkout's HEAD file. */
export function repositoryState(folder = root) {
	const common = git(
		folder,
		"rev-parse",
		"--path-format=absolute",
		"--git-common-dir",
	).output.trim();
	const bare = git(
		folder,
		"config",
		"--file",
		join(common, "config"),
		"--get",
		"core.bare",
	).output.trim();
	let head = "";
	try {
		head = readFileSync(join(common, "HEAD"), "utf8").trim();
	} catch {}
	return { common, bare: bare || "unset", head };
}

/** What a run changed of the shared repository, one line each; none when it is as it was. */
export function repositoryChanges(before, after) {
	return [
		...(before.bare === after.bare
			? []
			: [
					`core.bare of ${before.common} went ${before.bare} → ${after.bare}: the main checkout is no work tree any more; set it back: git config --file "${join(before.common, "config")}" core.bare false`,
				]),
		...(before.head === after.head
			? []
			: [`the main checkout's HEAD went "${before.head}" → "${after.head}"`]),
	];
}

/** What is ending as the run does (a git, a console) is given this long. */
const ENDS_BY_ITSELF_MS = 1_000;

/** What of the run marked `mark` still runs, and still does a second later: the same process, not its number again. */
function leftoversOf(mark) {
	const look = () => leftoversIn(processTable(), markedPids(mark), process.pid);
	const first = look();
	if (!first.length) return [];
	Atomics.wait(
		new Int32Array(new SharedArrayBuffer(4)),
		0,
		0,
		ENDS_BY_ITSELF_MS,
	);
	const wasThere = new Set(
		first.map(({ pid, startedMs }) => `${pid} ${startedMs}`),
	);
	return look().filter(({ pid, startedMs }) =>
		wasThere.has(`${pid} ${startedMs}`),
	);
}

/** Prints and stops each leftover of the run marked `mark` by its PID (its tree on Windows); how many there were. */
export function stopLeftovers(mark) {
	const left = leftoversOf(mark);
	for (const { pid, command } of left) {
		console.error(
			`left running after the tests: pid ${pid}  ${command.slice(0, 200)}`,
		);
		if (process.platform === "win32")
			spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"]);
		else
			try {
				process.kill(pid);
			} catch {
				// already gone
			}
	}
	return left.length;
}

if (resolve(process.argv[1] ?? "") === resolve(import.meta.filename)) {
	const [command, ...args] = process.argv.slice(2);
	if (!command) throw new Error("node tools/test-leftovers.mjs <command…>");
	const mark = markRun();
	const repository = repositoryState();
	const ran = spawnSync(command, args, {
		cwd: root,
		stdio: "inherit",
		shell: process.platform === "win32",
		env: gitEnvironment(),
	});
	const left = stopLeftovers(mark);
	const changed = repositoryChanges(repository, repositoryState());
	for (const line of changed)
		console.error(`the run changed the shared repository: ${line}`);
	console.log(
		`leftovers: ${left} process(es) left by ${command} ${args.join(" ")}; shared repository ${changed.length ? "CHANGED" : "as found"}`,
	);
	process.exit(left || changed.length ? 1 : (ran.status ?? 1));
}
