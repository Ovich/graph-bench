// The capture hooks as files the user's server can load: the binary embeds their sources as text and writes them, unchanged
// and read-only, to `<home>/capture/<version>/`, where `capture on` points the project's config (capture-hook#D1, D19).
// The version is in the path, so a hook never changes behind a configuration that names it.
import {
	chmodSync,
	mkdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import nodeHookSource from "../../capture/node/capture.mjs" with {
	type: "text",
};
import nodeStoreCaptureSource from "../../capture/node/store-capture.mjs" with {
	type: "text",
};
import pythonHookSource from "../../capture/python/graph_bench_capture.py" with {
	type: "text",
};
import { GBENCH_VERSION } from "../version";
import { benchHomeFolder } from "./instance-record";

const NODE_HOOK_RELATIVE_PATH = join("node", "capture.mjs");
/** The Node hook's store capture, imported by it from beside it. */
const NODE_STORE_CAPTURE_RELATIVE_PATH = join("node", "store-capture.mjs");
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

/** This build's hook folder: the version, and a dev build's sha (`GBENCH_BUILD`), so dev and npm never share one hook. */
const hookFolder = (): string =>
	join(
		benchHomeFolder(),
		"capture",
		process.env.GBENCH_BUILD
			? `${GBENCH_VERSION}-dev-${process.env.GBENCH_BUILD}`
			: GBENCH_VERSION,
	);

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

/** Writes this version's hook files once, as embedded; the instance calls it at its start. */
export function writeCaptureHookFiles(): CaptureHookPaths {
	const versionFolder = hookFolder();
	writeReadOnlyUnlessSame(
		join(versionFolder, NODE_STORE_CAPTURE_RELATIVE_PATH),
		nodeStoreCaptureSource,
	);
	writeReadOnlyUnlessSame(
		join(versionFolder, NODE_HOOK_RELATIVE_PATH),
		nodeHookSource,
	);
	writeReadOnlyUnlessSame(
		join(versionFolder, PYTHON_HOOK_RELATIVE_PATH),
		pythonHookSource,
	);
	return captureHookPaths();
}
