// Which process writes each capture file, and whether it is the attached Agent Server (dev-mode fix: a purge left three
// files "still written" and nobody could tell what wrote them). A capture file is named by the pid of the hooked
// process; a server started through a CLI or a watcher hooks the whole tree (the CLI, the watcher, the server), so a
// writer belongs to an attached server when it is the process listening on the server's port, or one of its ancestors or
// descendants. Any other writer is named by its command line, never guessed at: it may be another program of the
// project the hook reached (a dev server, a watcher). Nothing here stops a process: the human or the agent decides.
import { statSync } from "node:fs";
import { Calls } from "../calls";
import { processIsAlive } from "../lib/process-alive";
import {
	isSameProcess,
	listenersNow,
	processTable,
} from "../lib/process-table";
import { isSameFolder, mainFolderOf, sameFolderIn } from "../lib/repository";
import { hookLoadsOf, recordOfHookLoad } from "./hook-files";
import type { HookLoaded } from "./reading/capture-state";
import {
	firstLineAtOf,
	hookLoadedIn,
	lastLoadAtOf,
} from "./reading/capture-state";
import { isAnotherBuildsHook, thisBuildsHook } from "./reading/hook-build";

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

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/**
 * Each live pid's verdict on its file: whether it is still the process that writes it (T67b). A writer stays one; a
 * verdict of none is asked again once the file grows (a later process given the pid appending its load line, S1-1).
 */
const writerVerdicts = new Map<
	number,
	{ file: string; size: number; writes: boolean }
>();

const sizeOf = (file: string): number => {
	try {
		return statSync(file).size;
	} catch {
		return 0;
	}
};

/**
 * Whether the live pid wrote the file: it began it (its first line), or, the system having given the pid again, it
 * appends to it from its own load line on (S1-1). The system or the file saying nothing keeps it.
 */
function writesFile(
	pid: number,
	file: string,
	started: ReadonlyMap<number, number> | undefined,
): boolean {
	const wrote = firstLineAtOf(file);
	if (!started?.has(pid) || wrote === undefined) return true;
	if (isSameProcess(pid, wrote, started)) return true;
	const loaded = lastLoadAtOf(file);
	return loaded !== undefined && isSameProcess(pid, loaded, started);
}

/**
 * T67b: a capture file's process is gone: not running, or its pid now another program's (the system's start of it
 * after the file's first line, and after its last load line: S1-1). Probed once per live pid and file.
 */
export function captureWriterIsGone(
	pid: number,
	file: string,
	probe: ProcessProbe = systemProbe,
): boolean {
	if (!processIsAlive(pid)) {
		writerVerdicts.delete(pid);
		return true;
	}
	const held = writerVerdicts.get(pid);
	if (held?.file === file && held.writes) return false;
	const size = sizeOf(file);
	if (held?.file === file && held.size === size) return true;
	const writes = writesFile(pid, file, probe.startedAt?.([pid]));
	writerVerdicts.set(pid, { file, size, writes });
	return !writes;
}

/**
 * T116a, T117b: a hooked process writes this capture folder now: a writer of a file here, or a `gbench record`'s app by
 * its load mark, each still the process that began it (a pid the system gave to a later program is none).
 */
export const isHookedAppRunning = (
	captureFolder: string,
	probe: ProcessProbe = systemProbe,
): boolean => !hookedAppsOf(captureFolder, probe).next().done;

/** The project's folder in each checkout a hooked process of it runs in now; `project`, for one that doesn't say where. */
export const hookedAppFolders = (
	captureFolder: string,
	project: string,
	probe: ProcessProbe = systemProbe,
): string[] => [
	...new Set(
		[...hookedAppsOf(captureFolder, probe)].map(({ file, cwd }) =>
			file
				? Calls.captured.checkoutOf(file, project)
				: cwd
					? sameFolderIn(cwd, project)
					: project,
		),
	),
];

/** Whether one runs in this folder's own checkout. */
export const hookedAppRunsIn = ({
	captureFolder,
	folder,
}: {
	captureFolder: string;
	folder: string;
}): boolean =>
	hookedAppFolders(captureFolder, mainFolderOf(folder)).some((each) =>
		isSameFolder(each, folder),
	);

/** The probe, asked when processes started once for all of them: an answer takes half a second, and holds the bench. */
function askedOnce(probe: ProcessProbe, pids: () => number[]): ProcessProbe {
	let started: Map<number, number> | undefined;
	return {
		...probe,
		startedAt: () => {
			started ??= probe.startedAt?.(pids()) ?? new Map();
			return started;
		},
	};
}

/** Each hooked process that writes this capture folder: by its file there, or, none yet, by where its load mark says it runs. */
function* hookedAppsOf(
	captureFolder: string,
	probe: ProcessProbe,
): Generator<{ file?: string; cwd?: string }> {
	const withFile = new Set<number>();
	const filesByPid = Calls.captured.filesByPid(captureFolder);
	const loads = hookLoadsOf();
	const asked = askedOnce(probe, () =>
		[...new Set([...filesByPid.keys(), ...loads.keys()])].filter((pid) =>
			processIsAlive(pid),
		),
	);
	for (const [pid, files] of filesByPid) {
		const file = files.at(-1);
		// V3-9: a 0.2.x hook (its load line names no hook) has no store capture
		if (
			file &&
			hookLoadedIn(file)?.hook !== null &&
			!captureWriterIsGone(pid, file, asked)
		) {
			withFile.add(pid);
			yield { file };
		}
	}
	for (const pid of markVerdicts.keys())
		if (!loads.has(pid)) markVerdicts.delete(pid);
	for (const [pid, folder] of loads) {
		if (withFile.has(pid)) continue;
		const mark = recordOfHookLoad(pid, folder);
		if (!mark || !isSameFolder(mark.captureFolder, captureFolder)) continue;
		if (leftItsMark(pid, mark.startedAt, asked))
			yield mark.cwd ? { cwd: mark.cwd } : {};
	}
}

/** Each live pid's verdict on its load mark, kept as its file's is: the system's answer is a process of its own to run. */
const markVerdicts = new Map<number, { startedAt: number; isIts: boolean }>();

/** Whether a load mark's pid is still the process that left it; the system or the mark saying nothing keeps it. */
function leftItsMark(
	pid: number,
	startedAt: number | null,
	probe: ProcessProbe,
): boolean {
	if (startedAt === null) return true;
	const held = markVerdicts.get(pid);
	if (held?.startedAt === startedAt) return held.isIts;
	const started = probe.startedAt?.([pid]);
	if (!started?.has(pid)) return true;
	const isIts = isSameProcess(pid, startedAt, started);
	markVerdicts.set(pid, { startedAt, isIts });
	return isIts;
}

/** The live pids that write a capture file in this folder. */
export function livePidsIn(
	captureFolder: string,
	isAlive: (pid: number) => boolean = processIsAlive,
): number[] {
	return [...Calls.captured.filesByPid(captureFolder).keys()].filter(isAlive);
}

/** T103: a live process hooked by another build's hook than this bench's (`undefined`: no Node hook said), said with what
 * to do; none for this build's or the repository's source. */
export function olderHookLine(
	pid: number,
	hook: string | null | undefined,
): string[] {
	if (!isAnotherBuildsHook(hook)) return [];
	return [
		`pid ${pid} runs the hook of ${hook ?? "an older gbench"}; restart it to load ${thisBuildsHook()}'s`,
	];
}

/** The live pids still the processes that wrote their files: one reused by a program started after its file's first
 * line is none (V1-24, T22b). */
export function hookedPidsIn(
	captureFolder: string,
	probe: ProcessProbe = systemProbe,
): number[] {
	const pids = livePidsIn(captureFolder);
	const files = Calls.captured.filesByPid(captureFolder);
	const started = pids.length ? probe.startedAt?.(pids) : undefined;
	return pids.filter((pid) => {
		// its first day's first line: a later day's carries the time of its own
		const wrote = firstLineAtOf(files.get(pid)?.[0] ?? "");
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
function serversOfPids(
	pids: number[],
	serverUrls: string[],
	probe: ProcessProbe = systemProbe,
): { pid: number; server: string | null }[] {
	if (pids.length === 0) return [];
	const listeners = localListenersOf(serverUrls, probe);
	const parents = listeners.length > 0 ? probe.parents() : new Map();
	return pids.map((pid) => ({
		pid,
		server:
			listeners.find((listener) => sameTree(pid, listener.pid, parents))?.url ??
			null,
	}));
}

/** Each attached server on this machine whose port a process listens on, with that process; the others can't be seen. */
export function localListenersOf(
	serverUrls: string[],
	probe: ProcessProbe = systemProbe,
): { url: string; pid: number }[] {
	return serverUrls.flatMap((url) => {
		const parsed = new URL(url);
		if (!LOOPBACK.has(parsed.hostname)) return [];
		const port = Number(
			parsed.port || (parsed.protocol === "https:" ? 443 : 80),
		);
		const pid = probe.listeningPid(port);
		return pid === null ? [] : [{ url, pid }];
	});
}

/** The first of `pids` in the process tree of `listener` (itself, an ancestor or a descendant). */
export function pidInTreeOf(
	listener: number,
	pids: number[],
	parents: Map<number, number>,
): number | undefined {
	return pids.find((pid) => sameTree(pid, listener, parents));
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

/** The system's own answers, from its process table. */
export const systemProbe: ProcessProbe = {
	listeningPid: (port) =>
		listenersNow().find((listener) => listener.port === port)?.pid ?? null,
	parents: () => new Map(processTable().map(({ pid, ppid }) => [pid, ppid])),
	startedAt: (pids) =>
		new Map(processTable(pids).map(({ pid, startedMs }) => [pid, startedMs])),
	commandLines: (pids) =>
		new Map(processTable(pids).map(({ pid, command }) => [pid, command])),
};
