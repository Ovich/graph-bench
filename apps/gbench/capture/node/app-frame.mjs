// graph-bench capture, part of the Node capture hook (store-capture.mjs imports it): the app's frame that invoked a graph,
// as the unserved_graph status line says it (T102, FORMAT.md), so the agent knows where to name the graph.
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

/** The hook's own folder: its frames are never the app's. */
const HOOK_FOLDER = dirname(fileURLToPath(import.meta.url));
/** How deep a stack is read for the app's frame: LangGraph's own frames come first. */
const APP_FRAME_DEPTH = 60;

/**
 * The app's frame that invoked a graph, `file:line` (T102): the first of `stack` outside node_modules, Node's own and
 * the hook's folder; undefined when none is.
 */
export function firstAppFrameOf(stack, hookFolder = HOOK_FOLDER) {
	for (const line of String(stack ?? "")
		.split("\n")
		.slice(1)) {
		const frame = line.trim().replace(/^at (?:async )?/, "");
		const located = frame.endsWith(")")
			? frame.slice(frame.lastIndexOf("(") + 1, -1)
			: frame;
		const [, file, lineNumber] = /^(.+):(\d+):\d+$/.exec(located) ?? [];
		if (!file) continue;
		const path = file.startsWith("file://") ? pathOfUrl(file) : file;
		if (
			path.startsWith("node:") ||
			/[\\/]node_modules[\\/]/.test(path) ||
			path.startsWith(hookFolder)
		)
			continue;
		return `${path}:${lineNumber}`;
	}
	return undefined;
}

/** A frame's file URL as a path; one this platform cannot read as a path, as it was written (never a throw in the app). */
function pathOfUrl(url) {
	try {
		return fileURLToPath(url);
	} catch {
		return url;
	}
}

/** Where the app invoked the graph running now, read from a stack deep enough to pass LangGraph's frames. */
export function appFrameHere() {
	const depth = Error.stackTraceLimit;
	Error.stackTraceLimit = APP_FRAME_DEPTH;
	const { stack } = new Error();
	Error.stackTraceLimit = depth;
	return firstAppFrameOf(stack);
}
