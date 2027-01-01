// The store hook every version server loads (store-capture §5), whatever `capture on` says: this build's Node hook,
// written, and the `NODE_OPTIONS` a version server starts with, its env file's with the hook's `--import` in place of
// any of ours. Where it can't take the store, replays would read an empty store: refused.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import type { VersionHook } from "../versions";
import { fileUrlOf } from "./hook-location";
import { writePinnedHook } from "./pinned-hook";
import { NODE_OPTIONS_KEY, variableValue } from "./reading/env-file";
import { composedNodeOptions, importFlagFor } from "./reading/node-options";
import { storeCaptureLine } from "./store-capture-state";

export function versionHook(): VersionHook {
	const { nodeFile } = writePinnedHook();
	const flag = importFlagFor(fileUrlOf(nodeFile));
	return {
		nodeFile,
		// T40: never the instance's own NODE_OPTIONS, and no older hook of ours left beside this one
		nodeOptionsFor: (envText, loadersFrom) => {
			// C3-1: as the server starts, this build's file is there, whatever another build's gbench pruned since
			writePinnedHook();
			return composedNodeOptions({
				file: (envText && variableValue(envText, NODE_OPTIONS_KEY)) ?? "",
				loadersFrom,
				hookFlag: flag,
			});
		},
		refusalIn: storeHookRefusal,
	};
}

/** The LangGraph file the hook patches for invocations (`store-capture.mjs`), as a package installs it. */
const PREGEL_FILES = ["index.js", "index.cjs"].map((file) =>
	join("dist", "pregel", file),
);

/**
 * Why a server of the project at `folder` can't load the store hook (CLI decision 12): Node before 22.15, or a LangGraph
 * installed without its own files (bundled), which the hook can't patch; none where it can, or where nothing is
 * installed yet to tell.
 */
export function storeHookRefusal(folder: string): string | undefined {
	const why =
		/^store capture: off \((.+?)(; model calls are still captured)?\)$/.exec(
			storeCaptureLine(),
		)?.[1];
	if (why) return `replays would read an empty store: ${why}`;
	for (let at = folder; ; at = dirname(at)) {
		const langGraph = join(at, "node_modules", "@langchain", "langgraph");
		if (existsSync(langGraph))
			return PREGEL_FILES.some((file) => existsSync(join(langGraph, file)))
				? undefined
				: `replays would read an empty store: ${langGraph} holds no ${PREGEL_FILES[0]} (LangGraph bundled), which the store hook patches`;
		if (dirname(at) === at) return undefined;
	}
}
