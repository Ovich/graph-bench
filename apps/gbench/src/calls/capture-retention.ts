// A folder's capture retention in days (capture-hook#D14, US9): `gbench capture --retention <days>` writes it, as a plain
// number, beside the capture files; the instance reads it at its start, so the CLI writes nothing into the records.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CAPTURE_RETENTION_DAYS_DEFAULT } from "./consts";

const RETENTION_FILE = "retention-days";

/** The days the folder set, as the intake applies them (0 or a fraction written by hand too); the default (US9) when it
 * set none or the file holds no number. */
export function retentionDaysOf(captureFolder: string): number {
	try {
		const days = Number(
			readFileSync(join(captureFolder, RETENTION_FILE), "utf8").trim(),
		);
		return Number.isFinite(days) && days >= 0
			? days
			: CAPTURE_RETENTION_DAYS_DEFAULT;
	} catch {
		return CAPTURE_RETENTION_DAYS_DEFAULT;
	}
}

export function writeRetentionDays(captureFolder: string, days: number): void {
	mkdirSync(captureFolder, { recursive: true });
	writeFileSync(join(captureFolder, RETENTION_FILE), `${days}\n`);
}
