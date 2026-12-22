// node tools/test-leftovers.mjs <command…>   e.g. node tools/test-leftovers.mjs bun test
// Runs the command, then lists the processes it left behind: started since it began, their command line naming this
// checkout (a server, stand-in or instance the tests spawned from it). Each is printed, then stopped by its PID; exits 1
// when any was left, else with the command's own exit. tools/e2e.mjs runs the same check after its stacks. And the
// shared repository must be as the run found it (T35): `core.bare` and what the main checkout's HEAD points at, else
// the run fails naming what changed. The command runs without an inherited GIT_DIR (`git bisect run` sets one).
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const flat = (text) => text.replaceAll(/\\+/g, "/").toLowerCase();
const escaped = (text) => text.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Every process as `pid parent startMs command`, one a line. */
function processList() {
	if (process.platform === "win32")
		return spawnSync(
			"powershell.exe",
			[
				"-NoProfile",
				"-NonInteractive",
				"-Command",
				"[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process | ForEach-Object { \"$($_.ProcessId) $($_.ParentProcessId) $([DateTimeOffset]::new($_.CreationDate).ToUnixTimeMilliseconds()) $($_.CommandLine -replace '\\s+',' ')\" }",
			],
			{ encoding: "utf8", windowsHide: true, maxBuffer: 1e8 },
		).stdout;
	return spawnSync("ps", ["-A", "-ww", "-o", "pid=,ppid=,etimes=,args="], {
		encoding: "utf8",
	}).stdout.replace(
		/^\s*(\d+)\s+(\d+)\s+(\d+)/gm,
		(_, pid, parent, seconds) =>
			`${pid} ${parent} ${Date.now() - Number(seconds) * 1000}`,
	);
}

/**
 * The processes of `listing` started at or after `sinceMs` whose command line names `checkout` as a whole path, and that
 * descend from `runPid` where the list still tells it: a parent alive since before the run that is not the run's is
 * someone else's. `runPid`'s own ancestors are never one (T43: a driver shell started just before the run, the capped
 * run whose job holds it).
 */
export function leftoversIn(listing, sinceMs, checkout, runPid) {
	const named = new RegExp(`${escaped(flat(checkout))}(?=[/"'\\s]|$)`);
	const all = new Map(
		listing.split("\n").flatMap((line) => {
			const [, pid, parent, startMs, command = ""] =
				/^\s*(\d+) (\d+) (\d+) (.*?)\s*$/.exec(line) ?? [];
			return pid
				? [
						[
							Number(pid),
							{ parent: Number(parent), startMs: Number(startMs), command },
						],
					]
				: [];
		}),
	);
	const ancestors = new Set();
	for (let at = runPid; all.has(at) && !ancestors.has(at); ) {
		ancestors.add(at);
		at = all.get(at).parent;
	}
	const isOthers = (pid) => {
		for (let at = all.get(pid)?.parent, seen = 0; seen < 64; seen++) {
			if (at === runPid) return false;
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

/** What pins git to one repository: an inherited one points every test's git at it, whatever folder it names. */
const PINNING = new Set([
	"GIT_DIR",
	"GIT_WORK_TREE",
	"GIT_INDEX_FILE",
	"GIT_COMMON_DIR",
	"GIT_OBJECT_DIRECTORY",
	"GIT_ALTERNATE_OBJECT_DIRECTORIES",
	"GIT_NAMESPACE",
	"GIT_PREFIX",
]);
const unpinned = () =>
	Object.fromEntries(
		Object.entries(process.env).filter(([name]) => !PINNING.has(name)),
	);

/** The shared repository of `folder` as a run must leave it: its `core.bare`, and its main checkout's HEAD file. */
export function repositoryState(folder = root) {
	const common = spawnSync(
		"git",
		["-C", folder, "rev-parse", "--path-format=absolute", "--git-common-dir"],
		{ encoding: "utf8", windowsHide: true, env: unpinned() },
	).stdout.trim();
	const bare = spawnSync(
		"git",
		["config", "--file", join(common, "config"), "--get", "core.bare"],
		{ encoding: "utf8", windowsHide: true, env: unpinned() },
	).stdout.trim();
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
	leftoversIn(processList() ?? "", sinceMs, checkout, process.pid);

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
		env: unpinned(),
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
