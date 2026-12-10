// Where capture's files are: the hook pinned by version in the bench's home, and the folder its records go to.
import { realpathSync } from "node:fs";
import { Records } from "../records";

export interface PinnedHook {
	/** The Node hook, a file `--import` loads. */
	nodeFile: string;
	/** The folder the Python hook's `.pth` adds to `sys.path`. */
	pythonFolder: string;
}

/** A file's `file:///` URL as `NODE_OPTIONS` takes it, the path's spaces left as they are (D22 quotes them). */
export function fileUrlOf(file: string): string {
	const slashes = file.replaceAll("\\", "/");
	return slashes.startsWith("/") ? `file://${slashes}` : `file:///${slashes}`;
}

/** The folder the hooks of this project's server write to and its instance reads (D5): beside its records. */
export function captureFolderOf(projectFolder: string, home?: string): string {
	return Records.captureFolder(realpathSync.native(projectFolder), { home });
}
