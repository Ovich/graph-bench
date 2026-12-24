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
} from "node:fs";
import { join } from "node:path";
import type { SaidOnceNotice } from "@graph-bench/contracts";

/** The lines the next bare `gbench` or `doctor` says. */
const SAID_ONCE_FILE = "said-once.txt";
/** The lines the next answer of any verb says (UP-2). */
const ANY_ANSWER_FILE = "said-once-any-answer.txt";
/** The lines the instance makes Activity rows of, one JSON `{ at, text }` a line. */
const ACTIVITY_INBOX_FILE = "said-once-activity.txt";
/** The lines the page's banner shows, one JSON `{ at, text }` a line, kept a day. */
const BANNER_FILE = "said-once-banner.txt";
/** How long the banner shows a line, unless closed on the page first. */
const BANNER_KEPT_MS = 24 * 60 * 60 * 1000;

/** A line for the next CLI reader of the project's `recordsFolder`, after those not said yet; an Activity row and the
 * page's banner's for a day too. */
export function sayOnce(
	recordsFolder: string,
	line: string,
	/** `any answer`: too much to leave for a bare `gbench` or `doctor`, the next verb says it, whichever (UP-2). */
	sayer: "brief or doctor" | "any answer" = "brief or doctor",
): void {
	appendFileSync(
		join(
			recordsFolder,
			sayer === "any answer" ? ANY_ANSWER_FILE : SAID_ONCE_FILE,
		),
		`${line}\n`,
	);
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
export function recentSaidOnce(
	recordsFolder: string,
	/** The test's: what another process appends while the older lines are dropped. */
	whilePruning?: () => void,
): SaidOnceNotice[] {
	const path = join(recordsFolder, BANNER_FILE);
	if (!existsSync(path)) return [];
	const since = Date.now() - BANNER_KEPT_MS;
	const isRecent = (notice: SaidOnceNotice) => Date.parse(notice.at) > since;
	const all = noticesIn(readFileSync(path, "utf8"));
	if (all.every(isRecent)) return all;
	// taken whole before it is rewritten, so a line appended meanwhile lands in a new file and is kept beside the recent
	const taken = claimFile(path);
	if (taken !== undefined) {
		const recent = noticesIn(readFileSync(taken, "utf8")).filter(isRecent);
		whilePruning?.();
		appendFileSync(
			path,
			recent.map((notice) => `${JSON.stringify(notice)}\n`).join(""),
		);
		rmSync(taken, { force: true });
	}
	return existsSync(path)
		? noticesIn(readFileSync(path, "utf8"))
				.filter(isRecent)
				.sort((left, right) => Date.parse(left.at) - Date.parse(right.at))
		: [];
}

/** A file of the folder renamed aside for one reader only, so of two readers at once one wins it; its new path. */
function claimFile(path: string): string | undefined {
	if (!existsSync(path)) return undefined;
	const taken = `${path}.${process.pid}-${crypto.randomUUID()}`;
	try {
		renameSync(path, taken);
	} catch {
		return undefined;
	}
	return taken;
}

/** The lines not said yet in the project's `recordsFolder`, taken by one CLI reader only: none after its first. */
export const takeSaidOnce = (recordsFolder: string): string | undefined =>
	[
		takeSaidByAnyAnswer(recordsFolder),
		takeLinesOf(join(recordsFolder, SAID_ONCE_FILE)),
	]
		.filter(Boolean)
		.join("\n") || undefined;

/** Of those, the lines any verb's answer says. */
export const takeSaidByAnyAnswer = (
	recordsFolder: string,
): string | undefined => takeLinesOf(join(recordsFolder, ANY_ANSWER_FILE));

function takeLinesOf(path: string): string | undefined {
	const taken = claimFile(path);
	if (taken === undefined) return undefined;
	const text = readFileSync(taken, "utf8");
	rmSync(taken, { force: true });
	return text.trimEnd() || undefined;
}

/**
 * The lines no Activity row holds yet, taken by the one instance that writes them: the file is dropped only once
 * `writeRows` returned; when it throws, its lines go back for the next take.
 */
export function takeSaidForActivity(
	recordsFolder: string,
	writeRows: (notices: SaidOnceNotice[]) => void,
): void {
	const path = join(recordsFolder, ACTIVITY_INBOX_FILE);
	const taken = claimFile(path);
	if (taken === undefined) return;
	const text = readFileSync(taken, "utf8");
	try {
		writeRows(noticesIn(text));
	} catch (error) {
		appendFileSync(path, text);
		throw error;
	} finally {
		rmSync(taken, { force: true });
	}
}
