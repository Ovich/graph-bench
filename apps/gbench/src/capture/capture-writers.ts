// Which process writes each capture file, and whether it is the attached Agent Server (dev-mode fix: a purge left three
// files "still written" and nobody could tell the live server from ones left by earlier starts). A capture file is named
// by the pid of the hooked process; a server started through a CLI or a watcher hooks the whole tree (the CLI, the
// watcher, the server), so a writer belongs to an attached server when it is the process listening on the server's port,
// or one of its ancestors or descendants. Nothing here stops a process: the person or the agent decides.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { processIsAlive } from "../lib/process-alive";

/** A live capture writer and the attached server it belongs to, or null when it is none of them. */
export interface CaptureWriter {
	pid: number;
	server: string | null;
}

/** What the system says: the pid listening on a local port, and each process's parent. */
export interface ProcessProbe {
	listeningPid(port: number): number | null;
	parents(): Map<number, number>;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/** The live pids that write a capture file in this folder. */
export function livePidsIn(
	captureFolder: string,
	isAlive: (pid: number) => boolean = processIsAlive,
): number[] {
	let names: string[];
	try {
		names = readdirSync(captureFolder);
	} catch {
		return [];
	}
	return names
		.map((name) => Number(name.match(/^(\d+)\.jsonl$/)?.[1]))
		.filter((pid) => Number.isInteger(pid) && isAlive(pid));
}

/** Whether `a` and `b` are one process, or one is an ancestor of the other. */
function sameTree(a: number, b: number, parents: Map<number, number>): boolean {
	const isAncestor = (child: number, ancestor: number) => {
		const seen = new Set<number>();
		for (let pid: number | undefined = child; pid !== undefined; ) {
			if (pid === ancestor) return true;
			if (seen.has(pid)) return false;
			seen.add(pid);
			pid = parents.get(pid);
		}
		return false;
	};
	return isAncestor(a, b) || isAncestor(b, a);
}

/** Each writer with the attached local server it belongs to; servers off this machine are never matched. */
export function writersOf(
	pids: number[],
	serverUrls: string[],
	probe: ProcessProbe = systemProbe,
): CaptureWriter[] {
	if (pids.length === 0) return [];
	const listeners = serverUrls.flatMap((url) => {
		const parsed = new URL(url);
		if (!LOOPBACK.has(parsed.hostname)) return [];
		const port = Number(
			parsed.port || (parsed.protocol === "https:" ? 443 : 80),
		);
		const pid = probe.listeningPid(port);
		return pid === null ? [] : [{ url, pid }];
	});
	const parents = listeners.length > 0 ? probe.parents() : new Map();
	return pids.map((pid) => ({
		pid,
		server:
			listeners.find((listener) => sameTree(pid, listener.pid, parents))?.url ??
			null,
	}));
}

/** What a writer is: the attached server, or probably left from an earlier start. */
export function writerRole(writer: CaptureWriter): string {
	return writer.server === null
		? "not the attached server: probably left from an earlier start"
		: `the attached server at ${writer.server}`;
}

/** The words for one writer, in doctor. */
export function writerWords(writer: CaptureWriter): string {
	return `pid ${writer.pid}: ${writerRole(writer)}`;
}

function run(command: string, args: string[]): string {
	const result = spawnSync(command, args, {
		encoding: "utf8",
		windowsHide: true,
		timeout: 15_000,
	});
	return result.status === 0 ? result.stdout : "";
}

function powershell(script: string): string {
	return run("powershell.exe", [
		"-NoProfile",
		"-NonInteractive",
		"-Command",
		script,
	]);
}

export const systemProbe: ProcessProbe = {
	listeningPid(port) {
		const out =
			process.platform === "win32"
				? powershell(
						`(Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess`,
					)
				: run("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"]);
		const pid = Number.parseInt(out.trim().split(/\s+/)[0] ?? "", 10);
		return Number.isInteger(pid) ? pid : null;
	},
	parents() {
		const out =
			process.platform === "win32"
				? powershell(
						'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId)" }',
					)
				: run("ps", ["-A", "-o", "pid=,ppid="]);
		const parents = new Map<number, number>();
		for (const line of out.split(/\r?\n/)) {
			const [pid, ppid] = line.trim().split(/\s+/).map(Number);
			if (Number.isInteger(pid) && Number.isInteger(ppid))
				parents.set(pid as number, ppid as number);
		}
		return parents;
	},
};
