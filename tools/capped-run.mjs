// node tools/capped-run.mjs [--memory-mb <n>] <command> [args…]
// Runs a heavy command (a full `bun test`, tools/e2e.mjs) with a memory cap on its whole process tree, set at the OS
// level: NODE_OPTIONS caps only the node processes that inherit it, not the uv/python servers, bun or Chromium a suite
// starts. Prints the tree's peak at the end; when the cap kills the run it says `killed at the <n> MB cap: <command>`
// and exits 137. `--memory-mb 0` measures without a cap. The default cap is a full suite's measured peak with headroom.
// - Windows: a Job Object (tools/capped-run.ps1); also lists and stops any process the command left running.
// - Linux: a systemd user scope with MemoryMax. Without systemd-run (a container, macOS), or with one whose scope has no
//   memory controller (a GitHub runner, T91): a watchdog that sums the RSS of the command's process group and descendants
//   every 200 ms, kills them all at the cap, and lists and stops what the command left running in its group.
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// A full suite measured on Windows at bdfa801e: `bun test` 2981 MB, tools/e2e.mjs 5511 MB (Chromium and the example servers
// included); the default leaves about a quarter over the larger.
const DEFAULT_CAP_MB = 7000;

const argv = process.argv.slice(2);
let capMB = DEFAULT_CAP_MB;
if (argv[0] === "--memory-mb") {
	capMB = Number(argv[1]);
	argv.splice(0, 2);
}
if (argv[0] === "--") argv.shift();
if (!argv.length || !Number.isInteger(capMB) || capMB < 0)
	throw new Error(
		"node tools/capped-run.mjs [--memory-mb <n>] <command> [args…]",
	);
const shown = argv.join(" ");

function runInJobObject() {
	const script = resolve(import.meta.dirname, "capped-run.ps1");
	const ran = spawnSync(
		"powershell.exe",
		[
			"-NoProfile",
			"-ExecutionPolicy",
			"Bypass",
			"-File",
			script,
			"-MemoryMB",
			String(capMB),
		],
		{
			stdio: "inherit",
			windowsHide: true,
			env: { ...process.env, CAPPED_RUN_ARGV: JSON.stringify(argv) },
		},
	);
	return ran.status ?? 1;
}

/** The scope's cgroup, read from inside it: its memory.peak is there only where the user's manager has the memory controller. */
const readsScopeMemory =
	'cat "/sys/fs/cgroup$(cut -d: -f3 /proc/self/cgroup | tail -1)/memory.peak"';

async function runInMemoryScope() {
	const scopeProbe = spawnSync(
		"systemd-run",
		["--user", "--scope", "--quiet", "--", "sh", "-c", readsScopeMemory],
		{ encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
	);
	if (scopeProbe.status !== 0 && scopeProbe.error === undefined)
		// T91: a GitHub runner has systemd-run but delegates no memory controller to the user: no cap, no peak there
		console.error(
			"capped-run: systemd-run's scope has no memory controller here: the watchdog caps the run",
		);
	if (scopeProbe.status !== 0) return await runUnderRssWatchdog();
	const scratch = mkdtempSync(join(tmpdir(), "capped-run-"));
	const outcome = join(scratch, "outcome");
	const limits =
		capMB > 0 ? ["-p", `MemoryMax=${capMB}M`, "-p", "MemorySwapMax=0"] : [];
	// The shell stays in the scope after the command ends, so the scope's cgroup can still be read.
	const readCgroupAfter =
		'cg=/sys/fs/cgroup$(cut -d: -f3 /proc/self/cgroup | tail -1); out=$1; shift; "$@"; rc=$?; ' +
		'echo "$(cat $cg/memory.peak 2>/dev/null || echo 0) $(grep oom_kill $cg/memory.events | cut -d" " -f2) $rc" > "$out"; exit $rc';
	const ran = spawnSync(
		"systemd-run",
		[
			"--user",
			"--scope",
			"--quiet",
			...limits,
			"--",
			"sh",
			"-c",
			readCgroupAfter,
			"sh",
			outcome,
			...argv,
		],
		{ stdio: "inherit" },
	);
	let [peakBytes, oomKills] = [0, 0];
	try {
		[peakBytes, oomKills] = readFileSync(outcome, "utf8")
			.trim()
			.split(" ")
			.map(Number);
	} catch {}
	rmSync(scratch, { recursive: true, force: true });
	const killedAtCap = capMB > 0 && oomKills > 0;
	report(Math.round(peakBytes / 2 ** 20), killedAtCap);
	return killedAtCap ? 137 : (ran.status ?? 1);
}

let pageBytes;

/** Every process as pid → its parent, its process group and its resident bytes: /proc on Linux, `ps` elsewhere. */
function processTable() {
	const table = new Map();
	if (process.platform === "linux") {
		pageBytes ??=
			Number(spawnSync("getconf", ["PAGESIZE"], { encoding: "utf8" }).stdout) ||
			4096;
		for (const name of readdirSync("/proc")) {
			if (!/^\d+$/.test(name)) continue;
			try {
				const stat = readFileSync(`/proc/${name}/stat`, "utf8");
				// after the command's closing parenthesis: state, ppid, pgrp, … rss is the 22nd field from there
				const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
				table.set(Number(name), {
					parent: Number(fields[1]),
					group: Number(fields[2]),
					residentBytes: Number(fields[21]) * pageBytes,
					isEnding: fields[0] === "Z",
				});
			} catch {}
		}
		return table;
	}
	const listed = spawnSync("ps", ["-A", "-o", "pid=,ppid=,pgid=,rss=,stat="], {
		encoding: "utf8",
	}).stdout;
	for (const line of listed.split("\n")) {
		const [pid, parent, group, residentKB, state = ""] = line
			.trim()
			.split(/\s+/);
		if (Number(pid))
			table.set(Number(pid), {
				parent: Number(parent),
				group: Number(group),
				residentBytes: Number(residentKB) * 1024,
				isEnding: state.startsWith("Z"),
			});
	}
	return table;
}

/**
 * The command's own processes: its process group, whatever descends from it though it left the group, and whatever was
 * once seen so (`seen`, kept across samples), so a detached server whose parent ended is still the run's. One that leaves
 * its parent within a sample (200 ms) and starts its own session escapes: only a cgroup holds those.
 */
function processesOfRun(table, rootPid, seen) {
	const descends = (pid) => {
		for (let at = pid, hops = 0; at > 1 && hops < 64; hops++) {
			if (at === rootPid || seen.has(at)) return true;
			at = table.get(at)?.parent ?? 0;
		}
		return false;
	};
	const ours = [...table].filter(
		([pid, { group }]) => group === rootPid || descends(pid),
	);
	for (const [pid] of ours) seen.add(pid);
	return ours;
}

function stopAll(pids, rootPid) {
	try {
		process.kill(-rootPid, "SIGKILL");
	} catch {}
	for (const pid of pids)
		try {
			process.kill(pid, "SIGKILL");
		} catch {}
}

/** A process's command line, empty when it has none left (ending) or is gone; `ps` where there is no /proc. */
function commandLineOf(pid) {
	try {
		return readFileSync(`/proc/${pid}/cmdline`, "utf8")
			.replaceAll("\0", " ")
			.trim();
	} catch {}
	if (process.platform === "linux") return "";
	return spawnSync("ps", ["-o", "args=", "-p", String(pid)], {
		encoding: "utf8",
	}).stdout.trim();
}

/**
 * What the command really left running: looked at after a 1 s grace, so the stops it sent as it ended have landed, and
 * without the processes already ending (a zombie, or no command line left).
 */
async function leftRunning(rootPid, seen) {
	await new Promise((resume) => setTimeout(resume, 1000));
	return processesOfRun(processTable(), rootPid, seen).flatMap(
		([pid, { isEnding }]) => {
			const command = pid === rootPid || isEnding ? "" : commandLineOf(pid);
			return command ? [{ pid, command }] : [];
		},
	);
}

async function runUnderRssWatchdog() {
	// its own process group, so the whole run is one kill away
	const child = spawn(argv[0], argv.slice(1), {
		stdio: "inherit",
		detached: true,
	});
	let [peakBytes, killedAtCap] = [0, false];
	const seen = new Set();
	const sample = () => {
		const ours = processesOfRun(processTable(), child.pid, seen);
		const usedBytes = ours.reduce(
			(sum, [, { residentBytes }]) => sum + residentBytes,
			0,
		);
		peakBytes = Math.max(peakBytes, usedBytes);
		if (capMB > 0 && usedBytes > capMB * 2 ** 20 && !killedAtCap) {
			killedAtCap = true;
			stopAll(
				ours.map(([pid]) => pid),
				child.pid,
			);
		}
	};
	const watching = setInterval(sample, 200);
	for (const signal of ["SIGINT", "SIGTERM"])
		process.on(signal, () => stopAll([], child.pid));
	const status = await new Promise((settle) => {
		child.on("error", (error) => {
			console.error(`capped-run: cannot start ${argv[0]}: ${error.message}`);
			settle(127);
		});
		child.on("exit", (code, signal) => settle(code ?? (signal ? 128 + 9 : 1)));
	});
	clearInterval(watching);
	const left = await leftRunning(child.pid, seen);
	report(
		Math.round(peakBytes / 2 ** 20),
		killedAtCap,
		"resident in the tree, summed every 200 ms",
	);
	if (left.length) {
		console.error(
			`capped-run: ${left.length} process(es) left running by the command, now stopped:`,
		);
		for (const { pid, command } of left) console.error(`  ${pid} ${command}`);
		stopAll(
			left.map(({ pid }) => pid),
			child.pid,
		);
	}
	return killedAtCap ? 137 : status;
}

function report(peakMB, killedAtCap, measured = "used by the tree") {
	const capNote = capMB > 0 ? `cap ${capMB} MB` : "no cap";
	console.error(
		`capped-run: peak ${peakMB} MB ${measured} (${capNote}): ${shown}`,
	);
	if (killedAtCap) console.error(`killed at the ${capMB} MB cap: ${shown}`);
}

// last, so every declaration above is in place before the run starts
const exitCode =
	process.platform === "win32" ? runInJobObject() : await runInMemoryScope();
process.exit(exitCode);
