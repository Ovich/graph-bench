// How many days a capture folder keeps the calls of no kept run (capture-hook#D14, US9): the project's gbench.json says it,
// `capture."keep days"`, through the settings the bench writes for the hook; read at the instance's start.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Versions } from "../versions";
import { CAPTURE_RETENTION_DAYS_DEFAULT } from "./consts";

/** Where a flag of the capture verb wrote it before gbench.json held it: still read, under it. */
const OLD_RETENTION_FILE = "retention-days";

const readIn = <T>(folder: string, file: string, read: (text: string) => T) => {
	try {
		return read(readFileSync(join(folder, file), "utf8"));
	} catch {
		return undefined;
	}
};

export function retentionDaysOf(captureFolder: string): number {
	const said =
		readIn(
			captureFolder,
			Versions.HOOK_SETTINGS_FILE,
			(text) => JSON.parse(text).keepDays,
		) ??
		readIn(captureFolder, OLD_RETENTION_FILE, (text) => Number(text.trim()));
	return typeof said === "number" && Number.isFinite(said) && said >= 0
		? said
		: CAPTURE_RETENTION_DAYS_DEFAULT;
}
