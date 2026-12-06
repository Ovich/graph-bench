// A folder's capture retention in days (capture-hook#D14): `gbench capture --retention <days>` writes it, as a plain
// number, beside the capture files; the instance reads it, so the CLI writes nothing into the records.
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const RETENTION_FILE = "retention-days";

/** The days the folder set, `fallback` when it set none or the file holds no number. */
export function retentionDaysOf(
	captureFolder: string,
	fallback: number,
): number {
	try {
		const days = Number(
			readFileSync(join(captureFolder, RETENTION_FILE), "utf8").trim(),
		);
		return Number.isFinite(days) && days >= 0 ? days : fallback;
	} catch {
		return fallback;
	}
}
