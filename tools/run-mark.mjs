// Whose a process is: a run of the tests puts a mark in its environment, which all it starts inherits, a detached bench
// whose starter has ended too. A process's parent may be gone and its command line may name a checkout others work in;
// neither says who started it.
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export const RUN_MARK = "GBENCH_TEST_RUN";

/**
 * Marks all that `environment` is handed to from now on; the mark. A run inside another keeps the outer one's too.
 * @param {Record<string, string | undefined>} [environment]
 */
export function markRun(environment = process.env) {
	const mark = randomUUID();
	environment[RUN_MARK] = [environment[RUN_MARK], mark]
		.filter(Boolean)
		.join("/");
	return mark;
}

/** Windows: each process's own environment block, read by tools/run-mark.ps1; one that may not be read is not ours. */
const markedOnWindows = (mark) =>
	spawnSync(
		"powershell.exe",
		[
			"-NoProfile",
			"-NonInteractive",
			"-ExecutionPolicy",
			"Bypass",
			"-File",
			resolve(import.meta.dirname, "run-mark.ps1"),
			mark,
		],
		{ encoding: "utf8", windowsHide: true, maxBuffer: 1e8 },
	);
const markedOnLinux = (mark) =>
	readdirSync("/proc").filter((name) => {
		if (!/^\d+$/.test(name)) return false;
		try {
			return readFileSync(`/proc/${name}/environ`, "utf8").includes(mark);
		} catch {
			// ended meanwhile, or another user's
			return false;
		}
	});
/** macOS: `ps -E` puts the environment behind the command. */
const markedOnMac = (mark) =>
	(
		spawnSync("ps", ["-A", "-E", "-ww", "-o", "pid=,command="], {
			encoding: "utf8",
			maxBuffer: 1e8,
		}).stdout ?? ""
	)
		.split("\n")
		.filter((line) => line.includes(mark))
		.map((line) => line.trim().split(" ")[0]);

/** The pids of the processes that carry `mark`. */
export function markedPids(mark) {
	if (process.platform === "linux")
		return new Set(markedOnLinux(mark).map(Number));
	if (process.platform !== "win32")
		return new Set(markedOnMac(mark).map(Number));
	const { status, stdout, stderr } = markedOnWindows(mark);
	// an empty answer would read as nothing left running
	if (status !== 0) throw new Error(`tools/run-mark.ps1: ${stderr || status}`);
	return new Set(stdout.split(/\s+/).filter(Boolean).map(Number));
}
