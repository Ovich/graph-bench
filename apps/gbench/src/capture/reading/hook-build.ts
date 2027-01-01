// This build's capture hooks: the binary embeds their sources as text, and names their folder by the version and their
// content (`<home>/capture/<version>-<content>/`), so a hook never changes behind a server that loaded it (T19).
import { createHash } from "node:crypto";
import { basename, dirname, join } from "node:path";
import nodeAppFrameSource from "../../../capture/node/app-frame.mjs" with {
	type: "text",
};
import nodeHookSource from "../../../capture/node/capture.mjs" with {
	type: "text",
};
import nodeKeptValuesSource from "../../../capture/node/kept-values.mjs" with {
	type: "text",
};
import nodeLoopStepsSource from "../../../capture/node/loop-steps.mjs" with {
	type: "text",
};
import nodeReplayStoreSource from "../../../capture/node/replay-store.mjs" with {
	type: "text",
};
import nodeStoreCaptureSource from "../../../capture/node/store-capture.mjs" with {
	type: "text",
};
import pythonHookSource from "../../../capture/python/graph_bench_capture.py" with {
	type: "text",
};
import { benchHomeOf } from "../../lib/bench-home";
import { GBENCH_VERSION } from "../../lib/version";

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

export interface CaptureHookPaths {
	/** The Node hook's file, the one `--import` names. */
	nodeHook: string;
	/** The folder holding the Python hook's module, the one a `.pth` file adds to `sys.path`. */
	pythonHookFolder: string;
}

export const hookSources: [string, string][] = [
	[NODE_APP_FRAME_RELATIVE_PATH, nodeAppFrameSource],
	[NODE_KEPT_VALUES_RELATIVE_PATH, nodeKeptValuesSource],
	[NODE_LOOP_STEPS_RELATIVE_PATH, nodeLoopStepsSource],
	[NODE_REPLAY_STORE_RELATIVE_PATH, nodeReplayStoreSource],
	[NODE_STORE_CAPTURE_RELATIVE_PATH, nodeStoreCaptureSource],
	[NODE_HOOK_RELATIVE_PATH, nodeHookSource],
	[PYTHON_HOOK_RELATIVE_PATH, pythonHookSource],
];

/** This build's hook folder: the version and a digest of the hooks, the same for two builds whose hooks are the same. */
export const hookFolder = (): string =>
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
