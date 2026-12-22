// A process's command line and the end of its tree: how `gbench --stop` ends its own recorded instance when it no
// longer answers (dev-mode fix: a busy instance that `--stop` could not stop).
import { spawnSync } from "node:child_process";
import { processIsAlive } from "./process-alive";
import { processTable } from "./process-table";

/** The command line a pid runs, or null when it cannot be read (the process is gone, or the OS refuses). */
export const commandLineOf = (pid: number): string | null =>
	processTable([pid]).find((row) => row.pid === pid)?.command || null;

/** The line a person runs to end a process tree the bench will not end itself: off Windows, its group (started detached). */
export const treeStopLine = (
	pid: number,
	isWindows = process.platform === "win32",
): string => (isWindows ? `taskkill /PID ${pid} /T /F` : `kill -- -${pid}`);

/** Ends the pid and every process under it; true once the pid no longer runs. */
export async function endProcessTree(
	pid: number,
	limitMs = 5_000,
): Promise<boolean> {
	if (process.platform === "win32") {
		spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
			windowsHide: true,
			timeout: 10_000,
		});
	} else {
		try {
			// The instance is spawned detached: it leads its own process group.
			process.kill(-pid, "SIGKILL");
		} catch {
			try {
				process.kill(pid, "SIGKILL");
			} catch {
				// gone already, or not ours: the check below says which
			}
		}
	}
	const deadline = performance.now() + limitMs;
	while (processIsAlive(pid)) {
		if (performance.now() > deadline) return false;
		await Bun.sleep(50);
	}
	return true;
}
