// What the bench writes of a project's settings: its daily budget in `gbench.json`, a capture folder's `hook.json`.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { CaptureHookSettings } from "@graph-bench/contracts";
import {
	DOLLARS_A_DAY,
	HOOK_SETTINGS_FILE,
	hookSettingsOf,
	projectPlaceOf,
	settingsFileOf,
} from "./reading/project-config";

/**
 * Writes the daily budget in the project's gbench.json, the rest of the file as it stands, and gives its path; made where
 * there is none. Refused where the file is no JSON.
 */
export function writeDollarsADay(
	projectFolder: string,
	dollars: number,
): string {
	const { file } = projectPlaceOf(projectFolder);
	const path = file ?? settingsFileOf(projectFolder);
	const text = file ? readFileSync(file, "utf8") : "{}\n";
	const wanted = JSON.parse(text);
	wanted.budget = { ...wanted.budget, [DOLLARS_A_DAY]: dollars };
	const section = `"budget": { "${DOLLARS_A_DAY}": ${dollars} }`;
	const isEmpty = /^\s*\{\s*\}\s*$/.test(text);
	const edited = isEmpty
		? `{\n  ${section}\n}\n`
		: "budget" in JSON.parse(text)
			? text.replace(
					new RegExp(`("${DOLLARS_A_DAY}"\\s*:\\s*)[-+.\\deE]+`),
					(_, before: string) => before + dollars,
				)
			: text.replace(
					/\{(\s*)/,
					(_, gap: string) => `{${gap}${section},${gap || " "}`,
				);
	// by its words where that says what is wanted, else written anew
	const isAsWanted = isSameJson(edited, wanted);
	writeFileSync(
		path,
		isAsWanted ? edited : `${JSON.stringify(wanted, null, 2)}\n`,
	);
	return path;
}

function isSameJson(text: string, wanted: unknown): boolean {
	try {
		return isDeepStrictEqual(JSON.parse(text), wanted);
	} catch {
		return false;
	}
}

/** `hook.json` in a capture folder, from the project in these checkouts, when it is missing or says something old: the
 * graphs any of them serves (T15b), the seed the first's; a gbench.json refused takes away the
 * one written before, so the hook goes idle as said: why, for the brief to say. A version's server takes `benchSetup`, the
 * seed read from the caller's checkout, in place of its own (T69). */
export function writeHookSettings(
	captureFolder: string,
	projectFolders: readonly [string, ...string[]],
	benchSetup?: Omit<CaptureHookSettings, "servedGraphs">,
): string | undefined {
	const file = join(captureFolder, HOOK_SETTINGS_FILE);
	let settings: string;
	try {
		const [first, ...others] = projectFolders.map(hookSettingsOf) as [
			CaptureHookSettings,
			...CaptureHookSettings[],
		];
		const servedGraphs = [
			...new Set([first, ...others].flatMap((each) => each.servedGraphs)),
		];
		settings = `${JSON.stringify({ ...(benchSetup ?? first), servedGraphs })}\n`;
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
