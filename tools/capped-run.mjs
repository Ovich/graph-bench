// node tools/capped-run.mjs [--memory-mb <n>] <command> [args…]
// Runs a heavy command (a full `bun test`, tools/e2e.mjs) with a memory cap on its whole process tree, set at the OS
// level: NODE_OPTIONS caps only the node processes that inherit it, not the uv/python servers, bun or Chromium a suite
// starts. Prints the tree's peak at the end; when the cap kills the run it says `killed at the <n> MB cap: <command>`
// and exits 137. `--memory-mb 0` measures without a cap. The default cap is a full suite's measured peak with headroom.
// - Windows: a Job Object (tools/capped-run.ps1); also lists and stops any process the command left running.
// - Linux: a systemd user scope with MemoryMax; without systemd-run, `ulimit -v`, a cap per process, peak unknown.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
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

const exitCode =
	process.platform === "win32" ? runInJobObject() : runInMemoryScope();
process.exit(exitCode);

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

function runInMemoryScope() {
	const hasSystemdRun =
		spawnSync("systemd-run", ["--user", "--scope", "--quiet", "true"])
			.status === 0;
	if (!hasSystemdRun) return runUnderUlimit();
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

function runUnderUlimit() {
	console.error(
		"capped-run: no systemd-run; `ulimit -v` caps each process, not the tree, and no peak is measured",
	);
	const limit = capMB > 0 ? `ulimit -v ${capMB * 1024}; ` : "";
	const ran = spawnSync("sh", ["-c", `${limit}exec "$@"`, "sh", ...argv], {
		stdio: "inherit",
	});
	return ran.status ?? 1;
}

function report(peakMB, killedAtCap) {
	const capNote = capMB > 0 ? `cap ${capMB} MB` : "no cap";
	console.error(
		`capped-run: peak ${peakMB} MB used by the tree (${capNote}): ${shown}`,
	);
	if (killedAtCap) console.error(`killed at the ${capMB} MB cap: ${shown}`);
}
