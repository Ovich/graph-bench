// Which process writes each capture file, and whether it is the attached Agent Server (dev-mode fix: a purge left three
// files "still written" and nobody could tell what wrote them). A capture file is named by the pid of the hooked
// process; a server started through a CLI or a watcher hooks the whole tree (the CLI, the watcher, the server), so a
// writer belongs to an attached server when it is the process listening on the server's port, or one of its ancestors or
// descendants. Any other writer is named by its command line, never guessed at: it may be another program of the
// project the hook reached (a dev server, a watcher). Nothing here stops a process: the human or the agent decides.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { processIsAlive } from "../lib/process-alive";
import type { HookLoaded } from "./capture-state";
import { firstLineAtOf } from "./capture-state";

/** A live capture writer and the attached server it belongs to, or null when it is none of them. */
export interface CaptureWriter {
	pid: number;
	server: string | null;
	/** A writer that is not the attached server: its command line, shortened; null when the system did not say. */
	command?: string | null;
	/** The attached server's Node process: the hook it loaded, as its status lines say. */
	loaded?: HookLoaded;
}

/** What the system says: the pid listening on a local port, and each process's parent. */
export interface ProcessProbe {
	listeningPid(port: number): number | null;
	parents(): Map<number, number>;
	/** The command lines of these pids, as the system gives them. */
	commandLines(pids: number[]): Map<number, string>;
	/** When each of these pids started, epoch ms, as the system gives it. */
	startedAt?(pids: number[]): Map<number, number>;
}

/** The system gives a start to the second; a hook's first line comes after its process starts. */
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

/** The live pids still the processes that wrote their files: one reused by a program started after its file's first
 * line is none (V1-24, T22b). */
export function hookedPidsIn(
	captureFolder: string,
	probe: ProcessProbe = systemProbe,
): number[] {
	const pids = livePidsIn(captureFolder);
	const started = pids.length ? probe.startedAt?.(pids) : undefined;
	return pids.filter((pid) => {
		const wrote = firstLineAtOf(join(captureFolder, `${pid}.jsonl`));
		// the system or the file saying nothing of it: kept, never guessed away
		return (
			!started?.has(pid) ||
			wrote === undefined ||
			isSameProcess(pid, wrote, started)
		);
	});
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

/** Each pid with the attached local server whose process tree holds it; servers off this machine are never matched. */
export function serversOfPids(
	pids: number[],
	serverUrls: string[],
	probe: ProcessProbe = systemProbe,
): { pid: number; server: string | null }[] {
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

/** Each writer with the attached local server it belongs to, and the command line of one that is none of them. */
export function writersOf(
	pids: number[],
	serverUrls: string[],
	probe: ProcessProbe = systemProbe,
): CaptureWriter[] {
	const writers = serversOfPids(pids, serverUrls, probe);
	const others = writers.filter((writer) => writer.server === null);
	const commands =
		others.length > 0
			? probe.commandLines(others.map((writer) => writer.pid))
			: new Map<number, string>();
	return writers.map((writer) =>
		writer.server === null
			? {
					...writer,
					command: shortCommand(commands.get(writer.pid) ?? "") || null,
				}
			: writer,
	);
}

const MAX_WORDS = 3;

/** The words of a command line, quotes respected. */
function wordsOf(line: string): string[] {
	return [...line.matchAll(/"([^"]*)"|(\S+)/g)].map(
		(match) => match[1] ?? match[2] ?? "",
	);
}

/** One word as a human reads it: a package's name for a file inside node_modules, else the file's own name. */
function readableWord(word: string): string {
	const unix = word.replaceAll("\\", "/");
	const inPackage = unix.match(/node_modules\/((?:@[^/]+\/)?[^/]+)\//);
	if (inPackage?.[1]) return inPackage[1];
	if (!unix.includes("/")) return word;
	return unix.slice(unix.lastIndexOf("/") + 1);
}

/** A command line shortened to its first words, the interpreter and options left out: `tsx watch …`, `langgraphjs dev …`. */
export function shortCommand(line: string): string {
	const raw = wordsOf(line.trim());
	const kept: string[] = [];
	for (let i = 0; i < raw.length; i++) {
		const word = raw[i] ?? "";
		if (!word.startsWith("-")) {
			kept.push(word);
			continue;
		}
		// an option's value given as the next word (`--import file:///…/capture.mjs`) goes with it
		const next = raw[i + 1] ?? "";
		if (!word.includes("=") && /[\\/:]|^\d+$/.test(next)) i++;
	}
	let words = kept.map(readableWord);
	// an interpreter running a script file is named by the script (`node …/tsx/dist/cli.mjs` reads `tsx`)
	if (
		/^(node|python\d*(\.\d+)?|bun|deno)(\.exe)?$/i.test(words[0] ?? "") &&
		/[\\/]|\.[cm]?[jt]s$|\.py$/.test(kept[1] ?? "")
	)
		words = words.slice(1);
	const shown = words.slice(0, MAX_WORDS).join(" ");
	return words.length > MAX_WORDS ? `${shown} …` : shown;
}

/** What a writer is: the attached server, or another program, named by its command, never guessed at. */
export function writerRole(writer: CaptureWriter): string {
	if (writer.server !== null) return `the attached server at ${writer.server}`;
	return writer.command
		? `${writer.command} (not the attached server)`
		: "not the attached server";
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
	startedAt(pids) {
		const out =
			process.platform === "win32"
				? powershell(
						`Get-Process -Id ${pids.join(",")} -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Id) $(([DateTimeOffset]$_.StartTime).ToUnixTimeMilliseconds())" }`,
					)
				: run("ps", ["-o", "pid=,lstart=", "-p", pids.join(",")]);
		const started = new Map<number, number>();
		for (const line of out.split(/\r?\n/)) {
			const match = line.trim().match(/^(\d+)\s+(.*)$/);
			const at = Number(match?.[2]) || Date.parse(match?.[2] ?? "");
			if (match?.[1] && Number.isFinite(at)) started.set(Number(match[1]), at);
		}
		return started;
	},
	commandLines(pids) {
		const lines = new Map<number, string>();
		if (pids.length === 0) return lines;
		const out =
			process.platform === "win32"
				? powershell(
						`Get-CimInstance Win32_Process -Filter "${pids.map((pid) => `ProcessId=${pid}`).join(" OR ")}" | ForEach-Object { "$($_.ProcessId) $($_.CommandLine)" }`,
					)
				: run("ps", ["-o", "pid=,args=", "-p", pids.join(",")]);
		for (const line of out.split(/\r?\n/)) {
			const match = line.trim().match(/^(\d+)\s+(.*)$/);
			if (match?.[1] && match[2]) lines.set(Number(match[1]), match[2]);
		}
		return lines;
	},
};
