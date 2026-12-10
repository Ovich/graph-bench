// The hook files of this version as `capture` names them: where they are, and writing them (the instance's own writer).
// The file, not the instance's index: `runs/` reads the capture state and the index would close a cycle with it.
import {
	captureHookPaths,
	writeCaptureHookFiles,
} from "../instance/capture-hook-files";
import type { PinnedHook } from "./hook-location";

const asPinned = (paths: ReturnType<typeof captureHookPaths>): PinnedHook => ({
	nodeFile: paths.nodeHook,
	pythonFolder: paths.pythonHookFolder,
});

export const pinnedHookPaths = (): PinnedHook => asPinned(captureHookPaths());

export const writePinnedHook = (): PinnedHook =>
	asPinned(writeCaptureHookFiles());
