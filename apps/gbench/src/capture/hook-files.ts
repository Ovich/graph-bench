// The capture hooks as files the user's server can load: the binary embeds their sources as text and writes them, unchanged
// and read-only, to `<home>/capture/<version>-<content>/`, where `capture on` points the project's config (capture-hook#D1,
// D19). The version and the hooks' content are in the path, so a hook never changes behind a server that loaded it (T19).
import { createHash } from "node:crypto";
import {
	chmodSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import nodeAppFrameSource from "../../capture/node/app-frame.mjs" with {
	type: "text",
};
import nodeHookSource from "../../capture/node/capture.mjs" with {
	type: "text",
};
import nodeKeptValuesSource from "../../capture/node/kept-values.mjs" with {
	type: "text",
};
import nodeReplayStoreSource from "../../capture/node/replay-store.mjs" with {
	type: "text",
};
import nodeStoreCaptureSource from "../../capture/node/store-capture.mjs" with {
	type: "text",
};
import pythonHookSource from "../../capture/python/graph_bench_capture.py" with {
	type: "text",
};
import { benchHomeOf } from "../lib/bench-home";
import { processIsAlive } from "../lib/process-alive";
import { GBENCH_VERSION } from "../lib/version";

const NODE_HOOK_RELATIVE_PATH = join("node", "capture.mjs");
/** The Node hook's store capture, imported by it from beside it. */
const NODE_STORE_CAPTURE_RELATIVE_PATH = join("node", "store-capture.mjs");
/** The replay store, imported by the store capture from beside it. */
const NODE_REPLAY_STORE_RELATIVE_PATH = join("node", "replay-store.mjs");
/** The app's frame finder, imported by the store capture from beside it (T102). */
const NODE_APP_FRAME_RELATIVE_PATH = join("node", "app-frame.mjs");
/** What the store capture keeps of a value, imported by it from beside it. */
const NODE_KEPT_VALUES_RELATIVE_PATH = join("node", "kept-values.mjs");
const PYTHON_HOOK_FOLDER_RELATIVE_PATH = "python";
const PYTHON_HOOK_RELATIVE_PATH = join(
	PYTHON_HOOK_FOLDER_RELATIVE_PATH,
	"graph_bench_capture.py",
);
const READ_ONLY_MODE = 0o444;

interface CaptureHookPaths {
	/** The Node hook's file, the one `--import` names. */
	nodeHook: string;
	/** The folder holding the Python hook's module, the one a `.pth` file adds to `sys.path`. */
	pythonHookFolder: string;
}

/** Where each hook writes `<pid>` as a server loads it (capture.mjs, graph_bench_capture.py): its folder is in use. */
const LOADED_RELATIVE_PATH = "loaded";
/** Where each process that writes the hook files marks its `<pid>` while it lives (C3-1): its folder is in use. */
const HELD_RELATIVE_PATH = "held";
/** C3-1: how long a folder nobody marked is kept since it last changed: an older build holds nothing, and its bench may
 * be about to start a server on the folder it wrote. */
const UNMARKED_KEPT_MS = 24 * 60 * 60 * 1000;

const hookSources: [string, string][] = [
	[NODE_APP_FRAME_RELATIVE_PATH, nodeAppFrameSource],
	[NODE_KEPT_VALUES_RELATIVE_PATH, nodeKeptValuesSource],
	[NODE_REPLAY_STORE_RELATIVE_PATH, nodeReplayStoreSource],
	[NODE_STORE_CAPTURE_RELATIVE_PATH, nodeStoreCaptureSource],
	[NODE_HOOK_RELATIVE_PATH, nodeHookSource],
	[PYTHON_HOOK_RELATIVE_PATH, pythonHookSource],
];

/** This build's hook folder: the version and a digest of the hooks, the same for two builds whose hooks are the same. */
const hookFolder = (): string =>
	join(
		benchHomeOf(),
		"capture",
		`${GBENCH_VERSION}-${createHash("sha256")
			.update(hookSources.map(([, source]) => source).join("\0"))
			.digest("hex")
			.slice(0, 12)}`,
	);

/** This build's hook, as a hook names itself: its folder's name. */
export const thisBuildsHook = (): string =>
	basename(dirname(dirname(captureHookPaths().nodeHook)));

/** T103, V3-9: a Node hook's name (its load line's `hook`, null for a 0.2.x hook that names none) that is not this build's
 * nor the repository's source: its process runs on until restarted. */
export const isAnotherBuildsHook = (hook: string | null | undefined): boolean =>
	hook !== undefined && hook !== "source" && hook !== thisBuildsHook();

/** The hook a server loaded, said: this build's (or the repository's source), another's, one naming no version. */
export const hookBuildWords = (hook: string | null): string =>
	hook === thisBuildsHook() || hook === "source"
		? "this build"
		: hook === null
			? "hook of an older gbench"
			: `hook ${hook}`;

/** Where this build's hooks live, written or not. */
export function captureHookPaths(): CaptureHookPaths {
	const versionFolder = hookFolder();
	return {
		nodeHook: join(versionFolder, NODE_HOOK_RELATIVE_PATH),
		pythonHookFolder: join(versionFolder, PYTHON_HOOK_FOLDER_RELATIVE_PATH),
	};
}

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
): { record: number; startedAt: number | null; captureFolder: string } | null {
	try {
		const [record, startedAt, ...captureFolder] = readFileSync(
			join(dirname(hookFolder()), folder, LOADED_RELATIVE_PATH, String(pid)),
			"utf8",
		).split(" ");
		return Number(record) > 0
			? {
					record: Number(record),
					startedAt: Number(startedAt) || null,
					captureFolder: captureFolder.join(" "),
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

/** A load mark whose pid a later process holds, removed. */
export function forgetHookLoad(pid: number, folder: string): void {
	rmSync(
		join(dirname(hookFolder()), folder, LOADED_RELATIVE_PATH, String(pid)),
		{
			force: true,
		},
	);
}

/** Whether a live process marked the folder under `marks` (`loaded`, `held`). */
function isMarkedLive(
	folder: string,
	marks: string,
	isAlive: (pid: number) => boolean,
): boolean {
	try {
		return readdirSync(join(folder, marks)).some((pid) => isAlive(Number(pid)));
	} catch {
		// none marked it
		return false;
	}
}

/** When the folder or its Node hook's folder last changed, epoch ms; 0 when unreadable. */
function changedAt(folder: string): number {
	return Math.max(
		...[folder, join(folder, "node")].map((each) => {
			try {
				return statSync(each).mtimeMs;
			} catch {
				return 0;
			}
		}),
	);
}

/**
 * Every other build's hook folder no live process loaded or holds, nor changed within a day, removed: the current one and
 * those in use stay (T19, C3-1).
 */
export function pruneUnusedHookFolders(
	isAlive: (pid: number) => boolean = processIsAlive,
	now = Date.now(),
): string[] {
	const current = hookFolder();
	const home = dirname(current);
	return readdirSync(home, { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => join(home, entry.name))
		.filter(
			(folder) =>
				folder !== current &&
				!isMarkedLive(folder, LOADED_RELATIVE_PATH, isAlive) &&
				// C3-1: a bench of another build in the same home starts its version servers on its own hook
				!isMarkedLive(folder, HELD_RELATIVE_PATH, isAlive) &&
				now - changedAt(folder) > UNMARKED_KEPT_MS,
		)
		.filter((folder) => {
			try {
				rmSync(folder, { recursive: true, force: true });
				return true;
			} catch {
				// a file held open (Windows): the next start tries again
				return false;
			}
		});
}

/**
 * Writes this build's hook files once, as embedded, holds them for this process while it lives (the servers it starts
 * load them, C3-1), and prunes the unused ones; the instance calls it at its start, and before each version server.
 */
export function writeCaptureHookFiles(): CaptureHookPaths {
	const versionFolder = hookFolder();
	for (const [path, source] of hookSources)
		writeReadOnlyUnlessSame(join(versionFolder, path), source);
	holdHookFolder(versionFolder);
	pruneUnusedHookFolders();
	return captureHookPaths();
}

/** This process's mark in the folder, those of processes gone cleared. */
function holdHookFolder(versionFolder: string): void {
	const held = join(versionFolder, HELD_RELATIVE_PATH);
	mkdirSync(held, { recursive: true });
	for (const pid of readdirSync(held))
		if (!processIsAlive(Number(pid))) rmSync(join(held, pid), { force: true });
	writeFileSync(join(held, String(process.pid)), "");
}
