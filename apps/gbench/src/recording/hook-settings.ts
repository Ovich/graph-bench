// `hook.json` (store-capture §5): what the capture hook reads in its folder, the served graph ids, the seed declarations
// and the working tree's `dataVersion`. Written while recording is on: at `record on`, at the instance's start, and when
// gbench.json or langgraph.json changes (each intake tick compares). A version server's folder takes its own, from the
// version's checkout, through the same writer.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Versions } from "../versions";

export const HOOK_SETTINGS_FILE = "hook.json";

/** Writes the folder's `hook.json` from the project at `projectFolder`, when it says something new; a gbench.json that
 * does not parse leaves the one written before (the verbs that read it say why). */
export function writeHookSettings(
	captureFolder: string,
	projectFolder: string,
): void {
	let settings: string;
	try {
		settings = `${JSON.stringify(Versions.hookSettingsOf(projectFolder))}\n`;
	} catch {
		return;
	}
	const file = join(captureFolder, HOOK_SETTINGS_FILE);
	if (existsSync(file) && readFileSync(file, "utf8") === settings) return;
	if (existsSync(captureFolder)) writeFileSync(file, settings);
}

/** Recording off: the file goes with the folder the switch made. */
export function removeHookSettings(captureFolder: string): void {
	rmSync(join(captureFolder, HOOK_SETTINGS_FILE), { force: true });
}
