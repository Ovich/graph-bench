// `hook.json` (store-capture §5): what the capture hook reads in its folder, the served graph ids, the seed declarations
// and the working tree's `dataVersion`. Written while recording is on: at `record on`, at the instance's start, and when
// gbench.json or langgraph.json changes (each intake tick compares), by versions' writer, which a version server's folder
// takes too.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { Versions } from "../versions";

export const writeHookSettings = Versions.writeHookSettings;

/** Recording off: the file goes with the folder the switch made. */
export function removeHookSettings(captureFolder: string): void {
	rmSync(join(captureFolder, Versions.HOOK_SETTINGS_FILE), { force: true });
}
