// The capture hooks as files the user's server can load: the binary embeds their sources as text and writes them, unchanged
// and read-only, to `<home>/capture/<version>-<content>/`, where `capture on` points the project's config (capture-hook#D1,
// D19). The version and the hooks' content are in the path, so a hook never changes behind a server that loaded it (T19).
import { createHash } from "node:crypto";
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
import nodeLoopStepsSource from "../../capture/node/loop-steps.mjs" with {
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
/** An app run's steps, said to the store capture from beside it. */
const NODE_LOOP_STEPS_RELATIVE_PATH = join("node", "loop-steps.mjs");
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

/** Where each hook writes `<pid>` as a server loads it (capture.mjs, graph_bench_capture.py). */
const LOADED_RELATIVE_PATH = "loaded";

const hookSources: [string, string][] = [
	[NODE_APP_FRAME_RELATIVE_PATH, nodeAppFrameSource],
	[NODE_KEPT_VALUES_RELATIVE_PATH, nodeKeptValuesSource],
	[NODE_LOOP_STEPS_RELATIVE_PATH, nodeLoopStepsSource],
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
