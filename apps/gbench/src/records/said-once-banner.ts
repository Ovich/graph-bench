// The page's banner: what the bench did on its own in the last day, read at every poll and never taken; written and
// dropped by `said-once.ts`.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { SaidOnceNotice } from "@graph-bench/contracts";

/** The lines the page's banner shows, one JSON `{ at, text }` a line, kept a day. */
const BANNER_FILE = "said-once-banner.txt";
/** How long the banner shows a line, unless closed on the page first. */
const BANNER_KEPT_MS = 24 * 60 * 60 * 1000;

export const bannerFileIn = (recordsFolder: string): string =>
	join(recordsFolder, BANNER_FILE);

export const isStillInBanner = (notice: SaidOnceNotice): boolean =>
	Date.parse(notice.at) > Date.now() - BANNER_KEPT_MS;

/** The notices of a file of JSON lines; one that does not read is skipped. */
export function noticesIn(text: string): SaidOnceNotice[] {
	return text.split("\n").flatMap((line) => {
		try {
			return [JSON.parse(line) as SaidOnceNotice];
		} catch {
			return [];
		}
	});
}

/** The banner's notices of the last day. */
export function recentSaidOnce(recordsFolder: string): SaidOnceNotice[] {
	const path = bannerFileIn(recordsFolder);
	return existsSync(path)
		? noticesIn(readFileSync(path, "utf8"))
				.filter(isStillInBanner)
				.sort((left, right) => Date.parse(left.at) - Date.parse(right.at))
		: [];
}
