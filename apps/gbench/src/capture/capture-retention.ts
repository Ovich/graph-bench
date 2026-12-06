// How long captured calls are kept (capture-hook#D14, US9): a plain number of days in the capture folder, which the
// instance reads at its start (`calls/capture-retention.ts`); the CLI never writes into the records.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** The file the instance reads: the same name as `calls/capture-retention.ts`'s. */
const RETENTION_FILE = "retention-days";

/** Days captured calls are kept when the folder set none (US9). */
export const DEFAULT_RETENTION_DAYS = 7;

export function readRetentionDays(captureFolder: string): number {
	try {
		const days = Number(
			readFileSync(join(captureFolder, RETENTION_FILE), "utf8").trim(),
		);
		return Number.isInteger(days) && days >= 1 ? days : DEFAULT_RETENTION_DAYS;
	} catch {
		return DEFAULT_RETENTION_DAYS;
	}
}

export function writeRetentionDays(captureFolder: string, days: number): void {
	mkdirSync(captureFolder, { recursive: true });
	writeFileSync(join(captureFolder, RETENTION_FILE), `${days}\n`);
}
