// The hook files of this version as `capture` names them: where they are, and writing them.
import {
	captureHookPaths,
	holdCaptureHookFiles,
	writeCaptureHookFiles,
} from "./hook-files";
import type { PinnedHook } from "./hook-location";

const asPinned = (paths: ReturnType<typeof captureHookPaths>): PinnedHook => ({
	nodeFile: paths.nodeHook,
	pythonFolder: paths.pythonHookFolder,
});

export const pinnedHookPaths = (): PinnedHook => asPinned(captureHookPaths());

export const writePinnedHook = (): PinnedHook =>
	asPinned(writeCaptureHookFiles());

/** This build's hook written and held by this bench while it starts version servers on it (C3-1). */
export const heldPinnedHook = (): PinnedHook =>
	asPinned(holdCaptureHookFiles());
