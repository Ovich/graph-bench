// node tools/test-leftovers.mjs <command…>   e.g. node tools/test-leftovers.mjs bun test
// Runs the command, then lists the processes it left behind: started since it began, their command line naming this
// checkout (a server, stand-in or instance the tests spawned from it). Each is printed, then stopped by its PID; exits 1
// when any was left, else with the command's own exit. tools/e2e.mjs runs the same check after its stacks. And the
// shared repository must be as the run found it (T35): `core.bare` and what the main checkout's HEAD points at, else
// the run fails naming what changed. The command runs without an inherited GIT_DIR (`git bisect run` sets one).
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { git, gitEnvironment } from "./git.mjs";
import { processTable } from "./process-table.mjs";

const root = resolve(import.meta.dirname, "..");
const flat = (text) => text.replaceAll(/\\+/g, "/").toLowerCase();
/** The pid a POSIX orphan is reparented to. */
const ORPHANS_REAPER = 1;
const escaped = (text) => text.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The processes of `table` (tools/process-table.mjs's rows) started at or after `sinceMs` whose command line names `checkout` as a whole path, and that
 * descend from `runPid` where the list still tells it: a parent alive since before the run that is not the run's is
 * someone else's. `runPid`'s own ancestors are never one (T43: a driver shell started just before the run, the capped
 * run whose job holds it). One reparented to init is an orphan whose line is lost (T81).
 */
export function leftoversIn(table, sinceMs, checkout, runPid) {
	const named = new RegExp(`${escaped(flat(checkout))}(?=[/"'\\s]|$)`);
	const all = new Map(
		table.map(({ pid, ppid, startedMs, command }) => [
			pid,
			{ parent: ppid, startMs: startedMs, command },
		]),
	);
	const ancestors = new Set();
	for (let at = runPid; all.has(at) && !ancestors.has(at); ) {
		ancestors.add(at);
		at = all.get(at).parent;
	}
	const isOthers = (pid) => {
		for (let at = all.get(pid)?.parent, seen = 0; seen < 64; seen++) {
			if (at === runPid) return false;
			// T81: reparented to init, as a POSIX orphan is (a detached server whose starter ended): its line is lost too
			if (at === ORPHANS_REAPER) return false;
			const above = all.get(at);
			// gone, or its number reused since: the line is lost, so it may be ours
			if (!above || above.startMs > (all.get(pid)?.startMs ?? 0)) return false;
			if (above.startMs < sinceMs - 1000) return true;
			at = above.parent;
		}
		return false;
	};
	return [...all].flatMap(([pid, { startMs, command }]) =>
		!ancestors.has(pid) &&
		startMs >= sinceMs - 1000 &&
		named.test(flat(command)) &&
		!isOthers(pid)
			? [{ pid, command }]
			: [],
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

const leftoversSince = (sinceMs, checkout = root) =>
	leftoversIn(processTable(), sinceMs, checkout, process.pid);

/** Prints and stops each leftover by its PID (its tree on Windows); how many there were. */
export function stopLeftovers(sinceMs, checkout = root) {
	const left = leftoversSince(sinceMs, checkout);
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
	const sinceMs = Date.now();
	const repository = repositoryState();
	const ran = spawnSync(command, args, {
		cwd: root,
		stdio: "inherit",
		shell: process.platform === "win32",
		env: gitEnvironment(),
	});
	const left = stopLeftovers(sinceMs);
	const changed = repositoryChanges(repository, repositoryState());
	for (const line of changed)
		console.error(`the run changed the shared repository: ${line}`);
	console.log(
		`leftovers: ${left} process(es) left by ${command} ${args.join(" ")}; shared repository ${changed.length ? "CHANGED" : "as found"}`,
	);
	process.exit(left || changed.length ? 1 : (ran.status ?? 1));
}
