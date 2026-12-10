// A process's command line and the end of its tree: how `gbench --stop` ends its own recorded instance when it no
// longer answers (dev-mode fix: a busy instance that `--stop` could not stop).
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { processIsAlive } from "./process-alive";

/** The command line a pid runs, or null when it cannot be read (the process is gone, or the OS refuses). */
export function commandLineOf(pid: number): string | null {
	if (process.platform === "linux") {
		try {
			return readFileSync(`/proc/${pid}/cmdline`, "utf8")
				.split("\0")
				.join(" ")
				.trim();
		} catch {
			return null;
		}
	}
	const result =
		process.platform === "win32"
			? spawnSync(
					"powershell.exe",
					[
						"-NoProfile",
						"-NonInteractive",
						"-Command",
						`(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').CommandLine`,
					],
					{ encoding: "utf8", windowsHide: true, timeout: 10_000 },
				)
			: spawnSync("ps", ["-o", "command=", "-p", String(pid)], {
					encoding: "utf8",
					windowsHide: true,
					timeout: 10_000,
				});
	const line = result.status === 0 ? result.stdout.trim() : "";
	return line.length > 0 ? line : null;
}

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
