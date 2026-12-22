// T56, T59a, T151b: what the bench did on its own (a gather, the disk it freed, a repair), kept in the project's records
// folder three times, each read on its own: once for the first CLI read that says it (a bare `gbench`, `doctor`), never
// a page's poll; once for the Activity, a row the instance writes at its next read, which the page shows for good; and
// once for the page's banner, every poll's for a day, until the person closes it there.

import {
	appendFileSync,
	existsSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { SaidOnceNotice } from "@graph-bench/contracts";

/** The lines the next bare `gbench` or `doctor` says. */
const SAID_ONCE_FILE = "said-once.txt";
/** The lines the instance makes Activity rows of, one JSON `{ at, text }` a line. */
const ACTIVITY_INBOX_FILE = "said-once-activity.txt";
/** The lines the page's banner shows, one JSON `{ at, text }` a line, kept a day. */
const BANNER_FILE = "said-once-banner.txt";
/** How long the banner shows a line, unless closed on the page first. */
const BANNER_KEPT_MS = 24 * 60 * 60 * 1000;

/** A line for the next CLI reader of the project's `recordsFolder`, after those not said yet; an Activity row and the
 * page's banner's for a day too. */
export function sayOnce(recordsFolder: string, line: string): void {
	appendFileSync(join(recordsFolder, SAID_ONCE_FILE), `${line}\n`);
	const said = sayInActivity(recordsFolder, line);
	appendFileSync(join(recordsFolder, BANNER_FILE), `${JSON.stringify(said)}\n`);
}

/** A line its own command already said (a restart, an upgrade's copy): an Activity row only. */
export function sayInActivity(
	recordsFolder: string,
	line: string,
): SaidOnceNotice {
	const said: SaidOnceNotice = { at: new Date().toISOString(), text: line };
	appendFileSync(
		join(recordsFolder, ACTIVITY_INBOX_FILE),
		`${JSON.stringify(said)}\n`,
	);
	return said;
}

/** The notices of a file of JSON lines; one that does not read is skipped. */
function noticesIn(text: string): SaidOnceNotice[] {
	return text.split("\n").flatMap((line) => {
		try {
			return [JSON.parse(line) as SaidOnceNotice];
		} catch {
			return [];
		}
	});
}

/** The banner's notices of the last day, read and never taken; older ones dropped from the file as they go. */
export function recentSaidOnce(recordsFolder: string): SaidOnceNotice[] {
	const path = join(recordsFolder, BANNER_FILE);
	if (!existsSync(path)) return [];
	const all = noticesIn(readFileSync(path, "utf8"));
	const since = Date.now() - BANNER_KEPT_MS;
	const recent = all.filter((notice) => Date.parse(notice.at) > since);
	if (recent.length < all.length)
		writeFileSync(
			path,
			recent.map((notice) => `${JSON.stringify(notice)}\n`).join(""),
		);
	return recent;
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
export function takeSaidForActivity(recordsFolder: string): SaidOnceNotice[] {
	const text = takeFile(join(recordsFolder, ACTIVITY_INBOX_FILE));
	return text ? noticesIn(text) : [];
}
