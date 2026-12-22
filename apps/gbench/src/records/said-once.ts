// T56, T59a, T151b: what the bench did on its own (a gather, the disk it freed, a repair), kept in the project's records
// folder twice: once for the first CLI read that says it (a bare `gbench`, `doctor`), never a page's poll; and once for
// the Activity, a row the instance writes at its next read, which the page shows for good.
import {
	appendFileSync,
	existsSync,
	readFileSync,
	renameSync,
	rmSync,
} from "node:fs";
import { join } from "node:path";

/** The lines the next bare `gbench` or `doctor` says. */
const SAID_ONCE_FILE = "said-once.txt";
/** The lines the instance makes Activity rows of, one JSON `{ at, text }` a line. */
const ACTIVITY_INBOX_FILE = "said-once-activity.txt";

/** One line said once, as its Activity row keeps it: when it was said. */
export interface SaidForActivity {
	at: string;
	text: string;
}

/** A line for the next CLI reader of the project's `recordsFolder`, after those not said yet; an Activity row too. */
export function sayOnce(recordsFolder: string, line: string): void {
	appendFileSync(join(recordsFolder, SAID_ONCE_FILE), `${line}\n`);
	sayInActivity(recordsFolder, line);
}

/** A line its own command already said (a restart, an upgrade's copy): an Activity row only. */
export function sayInActivity(recordsFolder: string, line: string): void {
	const said: SaidForActivity = { at: new Date().toISOString(), text: line };
	appendFileSync(
		join(recordsFolder, ACTIVITY_INBOX_FILE),
		`${JSON.stringify(said)}\n`,
	);
}

/** The whole of a file of the folder, taken by one reader only: renamed first, so of two readers at once one wins it. */
function takeFile(path: string): string | undefined {
	if (!existsSync(path)) return undefined;
	const taken = `${path}.${process.pid}-${crypto.randomUUID()}`;
	try {
		renameSync(path, taken);
	} catch {
		return undefined;
	}
	const text = readFileSync(taken, "utf8");
	rmSync(taken, { force: true });
	return text;
}

/** The lines not said yet in the project's `recordsFolder`, taken by one CLI reader only: none after its first. */
export function takeSaidOnce(recordsFolder: string): string | undefined {
	return takeFile(join(recordsFolder, SAID_ONCE_FILE))?.trimEnd() || undefined;
}

/** The lines no Activity row holds yet, taken by the one instance that writes them. */
export function takeSaidForActivity(recordsFolder: string): SaidForActivity[] {
	const text = takeFile(join(recordsFolder, ACTIVITY_INBOX_FILE));
	if (!text) return [];
	return text.split("\n").flatMap((line) => {
		try {
			return [JSON.parse(line) as SaidForActivity];
		} catch {
			return [];
		}
	});
}
