// What the system lists of its processes (pid, parent, start, command line) and of what listens on a port: one reader
// for every caller, now (a blocking read) or soon (the caller answering meanwhile). tools/process-table.mjs is its twin
// for node. Each OS's lines are read here alone: a load fix lands once (field-019, T22b, T55). Linux's sockets and
// working folders are read from /proc, as Debian's and node's images ship no lsof (T78).
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, readlinkSync } from "node:fs";

interface ProcessRow {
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
const isLinux = process.platform === "linux";
/** How long one reading may take: past it, the reading is refused, never read as "none" (it was 2.5 s for discovery). */
const PROCESS_TABLE_LIMIT_MS = 15_000;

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

/**
 * `ps` words a start in the shell's language on a Mac (`Dim 27 déc …`), which no date is read from: asked in English,
 * its letters as they were, so a folder's accents still read. LC_ALL would settle both, so it is given up for them.
 */
function envFor([program]: Command): NodeJS.ProcessEnv {
	if (program !== "ps") return process.env;
	const { LC_ALL, ...env } = process.env;
	return { ...env, ...(LC_ALL ? { LC_CTYPE: LC_ALL } : {}), LC_TIME: "C" };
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

/** What listens, every socket: `netstat`'s, `lsof`'s (macOS; Linux reads /proc). */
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

/** `/proc/net/tcp{,6}`'s `0100007F:1F90`: the address's 32-bit words in the machine's (little-endian) order, hex. */
function procAddressOf(hex: string): string {
	const words = (hex.match(/.{8}/g) ?? []).map((word) =>
		(word.match(/../g) ?? [])
			.reverse()
			.map((byte) => Number.parseInt(byte, 16)),
	);
	const [first = [], second = [], third = [], fourth = []] = words;
	if (words.length === 1) return first.join(".");
	const isMappedV4 =
		[...first, ...second].every((byte) => byte === 0) &&
		third.join() === "0,0,255,255";
	if (isMappedV4) return fourth.join(".");
	const groups = words
		.flat()
		.flatMap((byte, at, bytes) =>
			at % 2 ? [] : [((byte << 8) | (bytes[at + 1] ?? 0)).toString(16)],
		);
	const shown = groups.join(":");
	return `[${shown === "0:0:0:0:0:0:0:0" ? "::" : shown === "0:0:0:0:0:0:0:1" ? "::1" : shown}]`;
}

/** The listening sockets of `/proc/net/tcp{,6}`'s text, by inode: state `0A` is LISTEN. */
export function procListeningOf(
	said: string,
): Map<string, { url: string; port: number }> {
	const listening = new Map<string, { url: string; port: number }>();
	for (const line of said.split("\n")) {
		const [, local = "", , state, , , , , , inode = ""] = line
			.trim()
			.split(/\s+/);
		const [hex = "", portHex = ""] = local.split(":");
		if (state !== "0A" || !portHex) continue;
		const host = procAddressOf(hex);
		const port = Number.parseInt(portHex, 16);
		listening.set(inode, {
			url: `http://${LOOPBACK_OF[host] ?? host}:${port}`,
			port,
		});
	}
	return listening;
}

/** A /proc entry's text or link, or nothing: another user's process, or one gone meanwhile. */
function procRead<T>(read: () => T, otherwise: T): T {
	try {
		return read();
	} catch {
		return otherwise;
	}
}

/** What listens, as /proc says: each listening socket's inode, matched to the process holding it among its fds. */
function procListeners(): Listener[] {
	const listening = procListeningOf(
		["/proc/net/tcp", "/proc/net/tcp6"]
			.map((file) => procRead(() => readFileSync(file, "utf8"), ""))
			.join("\n"),
	);
	if (listening.size === 0) return [];
	const pids = readdirSync("/proc").filter((name) => /^\d+$/.test(name));
	return pids.flatMap((pid) =>
		procRead(() => readdirSync(`/proc/${pid}/fd`), []).flatMap((fd) => {
			const link = procRead(() => readlinkSync(`/proc/${pid}/fd/${fd}`), "");
			const socket = listening.get(/^socket:\[(\d+)\]$/.exec(link)?.[1] ?? "");
			return socket ? [{ pid: Number(pid), ...socket }] : [];
		}),
	);
}

/** A command's output now; nothing when it fails or is late. */
function outputNow(command: Command): string {
	const ran = spawnSync(command[0], command.slice(1), {
		encoding: "utf8",
		env: envFor(command),
		windowsHide: true,
		timeout: PROCESS_TABLE_LIMIT_MS,
		maxBuffer: 1e8,
	});
	return ran.status === 0 ? ran.stdout : "";
}

/** A command's output, whatever it exits with; refused past `limitMs`, so a slow answer is never read as "none". */
async function outputSoon(command: Command, limitMs: number): Promise<string> {
	if (!Bun.which(command[0])) return "";
	const child = Bun.spawn(command, {
		env: envFor(command),
		stderr: "ignore",
		windowsHide: true,
	});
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

/** The system gives a start to the second; a file or a record naming a pid comes after its process starts. */
const START_SLACK_MS = 2_000;

/**
 * Whether the process the system says started at `started` for `pid` is still the one a file named at `since` (epoch
 * ms): started by then, a pid reused by a later program never (V1-24, T22b, T55); false where the system gives no start.
 */
export function isSameProcess(
	pid: number,
	since: number,
	started: ReadonlyMap<number, number>,
): boolean {
	const start = started.get(pid);
	return start !== undefined && start <= since + START_SLACK_MS;
}

/** Every process, or those `pids`, read now. */
export const processTable = (pids?: readonly number[]): ProcessRow[] =>
	pids?.length === 0 ? [] : rowsOf(outputNow(tableCommand(pids)));

/** Every process, as the system said them: refused where this very one is missing, a reading that failed or was cut. */
export function wholeTableOf(said: string): ProcessRow[] {
	const rows = rowsOf(said);
	if (!rows.some(({ pid }) => pid === process.pid))
		throw new Error("the process list was not read whole");
	return rows;
}

/** Every process, read without holding the caller; refused past `limitMs`, or not whole. None on a Linux without `ps`. */
export const processTableSoon = async (
	limitMs = PROCESS_TABLE_LIMIT_MS,
): Promise<ProcessRow[]> =>
	isLinux && !Bun.which("ps")
		? []
		: wholeTableOf(await outputSoon(tableCommand(), limitMs));

/** What listens on this machine now: each socket's address and its process. */
export const listenersNow = (): Listener[] =>
	isLinux ? procListeners() : listenersOf(outputNow(LISTENERS_COMMAND));

/** The same, read without holding the caller; refused past `limitMs`, or empty on Windows, which always listens itself. */
export async function listenersSoon(
	limitMs = PROCESS_TABLE_LIMIT_MS,
): Promise<Listener[]> {
	if (isLinux) return procListeners();
	const all = listenersOf(await outputSoon(LISTENERS_COMMAND, limitMs));
	if (isWindows && !all.length) throw new Error("netstat: no answer");
	return all;
}

/** The folder a process runs in, as /proc (Linux) or `lsof` (macOS) says it; none on Windows, which tells no one. */
export async function workingFolderSoon(
	pid: number,
	limitMs = PROCESS_TABLE_LIMIT_MS,
): Promise<string | undefined> {
	if (isWindows) return undefined;
	if (isLinux)
		return procRead<string | undefined>(
			() => readlinkSync(`/proc/${pid}/cwd`),
			undefined,
		);
	const said = await outputSoon(
		["lsof", "-a", "-p", `${pid}`, "-d", "cwd", "-Fn"],
		limitMs,
	);
	return /^n(.+)$/m.exec(said)?.[1];
}

/** Doctor's line when this machine's ports can't be read: macOS without `lsof`. */
export const listenersUnreadLine = (): string | undefined =>
	isWindows || isLinux || Bun.which("lsof")
		? undefined
		: "lsof not found: servers on this machine can't be found by port";
