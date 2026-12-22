// T56, T59a: what a start did on its own (a gather, the disk it freed), kept in the project's records folder until the
// first brief, doctor or page that reads takes it: said once, never only by the start that did it.
import {
	appendFileSync,
	existsSync,
	readFileSync,
	renameSync,
	rmSync,
} from "node:fs";
import { join } from "node:path";

const SAID_ONCE_FILE = "said-once.txt";

/** A line for the next reader of the project's `recordsFolder`, after those not said yet. */
export function sayOnce(recordsFolder: string, line: string): void {
	appendFileSync(join(recordsFolder, SAID_ONCE_FILE), `${line}\n`);
}

/** The lines not said yet in the project's `recordsFolder`, taken by one reader only: none after its first. */
export function takeSaidOnce(recordsFolder: string): string | undefined {
	const unsaid = join(recordsFolder, SAID_ONCE_FILE);
	if (!existsSync(unsaid)) return undefined;
	// renamed first: of two readers at once, one wins it
	const taken = `${unsaid}.${process.pid}-${crypto.randomUUID()}`;
	try {
		renameSync(unsaid, taken);
	} catch {
		return undefined;
	}
	const lines = readFileSync(taken, "utf8").trimEnd();
	rmSync(taken, { force: true });
	return lines || undefined;
}
