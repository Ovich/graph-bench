// The capture hooks as files the user's server can load: written, unchanged and read-only, where `reading/hook-build.ts` says
// this build's live, where `capture on` points the project's config (capture-hook#D1, D19); and which processes loaded them.
import {
	chmodSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { processIsAlive } from "../lib/process-alive";
import {
	type CaptureHookPaths,
	captureHookPaths,
	hookFolder,
	hookSources,
} from "./reading/hook-build";

const READ_ONLY_MODE = 0o444;

/** Where each hook writes `<pid>` as a server loads it (capture.mjs, graph_bench_capture.py). */
const LOADED_RELATIVE_PATH = "loaded";

function writeReadOnlyUnlessSame(path: string, source: string): void {
	try {
		if (readFileSync(path, "utf8") === source) return;
		rmSync(path, { force: true });
	} catch {
		// not written yet
	}
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, source, { mode: READ_ONLY_MODE });
	chmodSync(path, READ_ONLY_MODE);
}

/** Each live process that loaded one of this home's hooks (its `loaded/<pid>`), by pid: that hook folder's name. */
export function hookLoadsOf(
	isAlive: (pid: number) => boolean = processIsAlive,
): Map<number, string> {
	const home = dirname(hookFolder());
	const loads = new Map<number, string>();
	let folders: string[] = [];
	try {
		folders = readdirSync(home);
	} catch {
		// no hook written in this home yet
	}
	for (const folder of folders) {
		let pids: string[] = [];
		try {
			pids = readdirSync(join(home, folder, LOADED_RELATIVE_PATH));
		} catch {
			// none loaded it since loads were marked
		}
		for (const pid of pids.map(Number))
			if (Number.isInteger(pid) && isAlive(pid)) loads.set(pid, folder);
	}
	return loads;
}

/**
 * The `gbench record` whose app loaded the hook as `pid` and when that process started, as its load mark says (T43, T55);
 * null for a server started otherwise.
 */
export function recordOfHookLoad(
	pid: number,
	folder: string,
): {
	record: number;
	startedAt: number | null;
	captureFolder: string;
	/** Where it runs; none by a hook from before it was marked. */
	cwd?: string;
} | null {
	try {
		const [mark = "", cwd] = readFileSync(
			join(dirname(hookFolder()), folder, LOADED_RELATIVE_PATH, String(pid)),
			"utf8",
		).split("\n");
		const [record, startedAt, ...captureFolder] = mark.split(" ");
		return Number(record) > 0
			? {
					record: Number(record),
					startedAt: Number(startedAt) || null,
					captureFolder: captureFolder.join(" "),
					...(cwd ? { cwd } : {}),
				}
			: null;
	} catch {
		return null;
	}
}

/** Each live process a `gbench record` runs that writes to `captureFolder`, by its load mark (T84). */
export const recordedAppPids = (captureFolder: string): number[] =>
	[...hookLoadsOf()].flatMap(([pid, folder]) =>
		recordOfHookLoad(pid, folder)?.captureFolder === captureFolder ? [pid] : [],
	);

/**
 * Whether a process of `record`'s app loaded a hook since it started, ended or not. A mark that names no record (the
 * Python hook's) and was left in that time counts as its own: a load is never denied on a doubt.
 */
export function hasLoadedHookSince(record: number, startedAt: number): boolean {
	const home = dirname(hookFolder());
	const namesOf = (folder: string) =>
		existsSync(folder) ? readdirSync(folder) : [];
	return namesOf(home).some((build) => {
		const marks = join(home, build, LOADED_RELATIVE_PATH);
		return namesOf(marks).some((pid) => {
			const mark = join(marks, pid);
			if (statSync(mark).mtimeMs < startedAt) return false;
			const markedBy = Number(readFileSync(mark, "utf8").split(" ")[0]);
			return !markedBy || markedBy === record;
		});
	});
}

/** A load mark whose pid a later process holds, removed. */
export function forgetHookLoad(pid: number, folder: string): void {
	rmSync(
		join(dirname(hookFolder()), folder, LOADED_RELATIVE_PATH, String(pid)),
		{
			force: true,
		},
	);
}

/**
 * Writes this build's hook files once, as embedded; the instance calls it at its start, and before each version server.
 * Another build's folder is never removed: a project's env file may name it, and its app would fail to start.
 */
export function writeCaptureHookFiles(): CaptureHookPaths {
	const versionFolder = hookFolder();
	for (const [path, source] of hookSources)
		writeReadOnlyUnlessSame(join(versionFolder, path), source);
	return captureHookPaths();
}
