// What the system lists of its processes (pid, parent, start, command line) and of what listens on a port: one reader
// for every caller, now (a blocking read) or soon (the caller answering meanwhile). tools/process-table.mjs is its twin
// for node. Each OS's lines are read here alone: a load fix lands once (field-019, T22b, T55).
import { spawnSync } from "node:child_process";

export interface ProcessRow {
	pid: number;
	/** Its parent's pid, as the system says it: that process may be gone, its pid reused. */
	ppid: number;
	/** Epoch ms, to the second. */
	startedMs: number;
	/** Its command line, every run of white space one space. */
	command: string;
}

export interface Listener {
	pid: number;
	url: string;
	port: number;
}

type Command = [string, ...string[]];

const isWindows = process.platform === "win32";
/** How long one reading may take: past it, the reading is refused, never read as "none" (it was 2.5 s for discovery). */
export const PROCESS_TABLE_LIMIT_MS = 15_000;

/** Every process, or those `pids`: one line each, `pid ppid startMs command`. */
function tableCommand(pids?: readonly number[]): Command {
	if (isWindows)
		return [
			"powershell.exe",
			"-NoProfile",
			"-NonInteractive",
			"-Command",
			`[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process${pids ? ` -Filter "${pids.map((pid) => `ProcessId=${pid}`).join(" OR ")}"` : ""} | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $([DateTimeOffset]::new($_.CreationDate).ToUnixTimeMilliseconds()) $($_.CommandLine -replace '\\s+',' ')" }`,
		];
	return [
		"ps",
		"-ww",
		"-o",
		"pid=,ppid=,lstart=,args=",
		...(pids ? ["-p", pids.join(",")] : ["-A"]),
	];
}

/** `ps`'s start is five words, `Mon Dec 22 10:00:00 2026`; PowerShell's, epoch ms. */
const TABLE_LINE =
	/^\s*(\d+)\s+(\d+)\s+(\d+|\w+\s+\w+\s+\d+\s+[\d:]+\s+\d+)\s*(.*?)\s*$/;

function rowsOf(said: string): ProcessRow[] {
	return said.split("\n").flatMap((line) => {
		const [, pid, ppid, start = "", command = ""] = TABLE_LINE.exec(line) ?? [];
		const startedMs = /^\d+$/.test(start) ? Number(start) : Date.parse(start);
		return pid && Number.isFinite(startedMs)
			? [
					{
						pid: Number(pid),
						ppid: Number(ppid),
						startedMs,
						command: command.replace(/\s+/g, " "),
					},
				]
			: [];
	});
}

/** What listens, every socket: `netstat`'s, `lsof`'s. */
const LISTENERS_COMMAND: Command = isWindows
	? ["netstat", "-ano"]
	: ["lsof", "-nP", "-iTCP", "-sTCP:LISTEN", "-Fpn"];

/** `netstat`'s line, its state word in the system's language: what listens has no far end. */
const NETSTAT_LINE =
	/^\s*TCP\s+(\S+):(\d+)\s+(?:0\.0\.0\.0|\[::\]):0\s.*?(\d+)\s*$/;
const LOOPBACK_OF: Record<string, string> = {
	"0.0.0.0": "127.0.0.1",
	"*": "127.0.0.1",
	"[::]": "[::1]",
};

function listenersOf(said: string): Listener[] {
	// `lsof` says a process once, `p<pid>`, then `n<host>:<port>` for each of its sockets
	let holder = "";
	return said.split("\n").flatMap((line) => {
		if (line.startsWith("p")) holder = line.slice(1);
		const [, host = "", port, pid = holder] =
			(isWindows ? NETSTAT_LINE : /^n(.+):(\d+)$/).exec(line.trim()) ?? [];
		const url = `http://${LOOPBACK_OF[host] ?? host}:${port}`;
		return port ? [{ pid: Number(pid), url, port: Number(port) }] : [];
	});
}

/** A command's output now; nothing when it fails or is late. */
function outputNow(command: Command): string {
	const ran = spawnSync(command[0], command.slice(1), {
		encoding: "utf8",
		windowsHide: true,
		timeout: PROCESS_TABLE_LIMIT_MS,
		maxBuffer: 1e8,
	});
	return ran.status === 0 ? ran.stdout : "";
}

/** A command's output, whatever it exits with; refused past `limitMs`, so a slow answer is never read as "none". */
async function outputSoon(command: Command, limitMs: number): Promise<string> {
	if (!Bun.which(command[0])) return "";
	const child = Bun.spawn(command, { stderr: "ignore", windowsHide: true });
	let isLate = false;
	const limit = setTimeout(() => {
		isLate = true;
		child.kill();
	}, limitMs);
	const text = await new Response(child.stdout).text();
	clearTimeout(limit);
	if (isLate) throw new Error(`${command[0]}: no answer in time`);
	return text;
}

/** Every process, or those `pids`, read now. */
export const processTable = (pids?: readonly number[]): ProcessRow[] =>
	pids?.length === 0 ? [] : rowsOf(outputNow(tableCommand(pids)));

/** Every process, read without holding the caller; refused past `limitMs`. */
export const processTableSoon = async (
	limitMs = PROCESS_TABLE_LIMIT_MS,
): Promise<ProcessRow[]> => rowsOf(await outputSoon(tableCommand(), limitMs));

/** What listens on this machine now: each socket's address and its process. */
export const listenersNow = (): Listener[] =>
	listenersOf(outputNow(LISTENERS_COMMAND));

/** The same, read without holding the caller; refused past `limitMs`. */
export const listenersSoon = async (
	limitMs = PROCESS_TABLE_LIMIT_MS,
): Promise<Listener[]> =>
	listenersOf(await outputSoon(LISTENERS_COMMAND, limitMs));

/** The folder a process runs in, as `lsof` says it; none on Windows, which tells no one. */
export async function workingFolderSoon(
	pid: number,
	limitMs = PROCESS_TABLE_LIMIT_MS,
): Promise<string | undefined> {
	if (isWindows) return undefined;
	const said = await outputSoon(
		["lsof", "-a", "-p", `${pid}`, "-d", "cwd", "-Fn"],
		limitMs,
	);
	return /^n(.+)$/m.exec(said)?.[1];
}
