// The hook files of this version as `capture` names them: where they are, and writing them.

import { writeCaptureHookFiles } from "./hook-files";
import type { PinnedHook } from "./hook-location";
import { captureHookPaths } from "./reading/hook-build";

const asPinned = (paths: ReturnType<typeof captureHookPaths>): PinnedHook => ({
	nodeFile: paths.nodeHook,
	pythonFolder: paths.pythonHookFolder,
});

export const pinnedHookPaths = (): PinnedHook => asPinned(captureHookPaths());

export const writePinnedHook = (): PinnedHook =>
	asPinned(writeCaptureHookFiles());
