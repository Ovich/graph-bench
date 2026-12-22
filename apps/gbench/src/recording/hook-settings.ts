// `hook.json` (store-capture §5): what the capture hook reads in its folder, the served graph ids, the seed declarations
// and the working tree's `dataVersion`. Written while recording is on: at `record on`, at the instance's start, and when
// gbench.json or langgraph.json changes (each intake tick compares). A version server's folder takes its own, from the
// version's checkout, through the same writer.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Versions } from "../versions";

const HOOK_SETTINGS_FILE = "hook.json";

/** Writes the folder's `hook.json` from the project at `projectFolder`, when it is missing or says something old; a
 * gbench.json refused takes away the one written before, so the hook goes idle as said: why, for the brief to say. */
export function writeHookSettings(
	captureFolder: string,
	projectFolder: string,
): string | undefined {
	const file = join(captureFolder, HOOK_SETTINGS_FILE);
	let settings: string;
	try {
		settings = `${JSON.stringify(Versions.hookSettingsOf(projectFolder))}\n`;
	} catch (error) {
		rmSync(file, { force: true });
		return `hook.json not written: ${(error as Error).message}`;
	}
	if (existsSync(file) && readFileSync(file, "utf8") === settings) return;
	try {
		writeFileSync(file, settings);
	} catch (error) {
		return `hook.json not written: ${(error as Error).message}`;
	}
}

/** Recording off: the file goes with the folder the switch made. */
export function removeHookSettings(captureFolder: string): void {
	rmSync(join(captureFolder, HOOK_SETTINGS_FILE), { force: true });
}
