// What the system lists of its processes (pid, parent, start, command line), for the dev tooling's .mjs scripts, as
// apps/gbench/src/lib/process-table.ts reads it for the TypeScript side (node runs these, without TypeScript).
import { spawnSync } from "node:child_process";

/** `ps`'s start is five words, `Mon Dec 22 10:00:00 2026`; PowerShell's, epoch ms. */
const TABLE_LINE =
	/^\s*(\d+)\s+(\d+)\s+(\d+|\w+\s+\w+\s+\d+\s+[\d:]+\s+\d+)\s*(.*?)\s*$/;

/** Every process: `{ pid, ppid, startedMs, command }`, every run of white space in its command line one space. */
export function processTable() {
	const [command, ...args] =
		process.platform === "win32"
			? [
					"powershell.exe",
					"-NoProfile",
					"-NonInteractive",
					"-Command",
					"[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process | ForEach-Object { \"$($_.ProcessId) $($_.ParentProcessId) $([DateTimeOffset]::new($_.CreationDate).ToUnixTimeMilliseconds()) $($_.CommandLine -replace '\\s+',' ')\" }",
				]
			: ["ps", "-ww", "-o", "pid=,ppid=,lstart=,args=", "-A"];
	const said = spawnSync(command, args, {
		encoding: "utf8",
		windowsHide: true,
		maxBuffer: 1e8,
	}).stdout;
	return (said ?? "").split("\n").flatMap((line) => {
		const [, pid, ppid, start = "", text = ""] = TABLE_LINE.exec(line) ?? [];
		const startedMs = /^\d+$/.test(start) ? Number(start) : Date.parse(start);
		return pid && Number.isFinite(startedMs)
			? [
					{
						pid: Number(pid),
						ppid: Number(ppid),
						startedMs,
						command: text.replace(/\s+/g, " "),
					},
				]
			: [];
	});
}
