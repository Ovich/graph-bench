// The judges' answers recorded as each file comes in (node-replay §3 compare, kept as at the tag): the page fills in as
// judges finish; `compare` and `show compare:<n>` stay the reads of the verdict. It reads only while judging can be under
// way: a line running, files handed out lately, or a file waiting while somebody looks (a page's read takes none in,
// page-apart#D1); an idle bench reads nothing, and the next line reads what came in.
import { Compare } from "../compare";
import { Work } from "../experiment/work";
import { Records } from "../records";
import type { InstanceContext } from "./verb-routes";

export const JUDGE_WATCH_EVERY_MS = 5_000;
/** How long after the last file handed out its answers are still watched for, with no line running. */
export const JUDGE_WATCH_AFTER_MS = 30 * 60_000;

const isJudging = ({ records }: InstanceContext, now = Date.now()) =>
	Records.inEveryPlace(records).some(
		(its) =>
			Work.isUnderway(its) ||
			[...Work.handed(its).values()].some(
				({ at }) => now - at < JUDGE_WATCH_AFTER_MS,
			),
	);

export function startJudgeWatch(
	context: InstanceContext,
	/** How many pages are open on the bench. */
	openPages: () => number,
) {
	const { records } = context;
	const isLookedAt = () =>
		openPages() > 0 && Compare.isJudgeFileWaiting(records);
	const tick = () => {
		if (!isJudging(context) && !isLookedAt()) return [];
		try {
			return Compare.readJudgesNow(records);
		} catch {
			// a file being written, read half: the next tick reads it whole
			return [];
		}
	};
	const timer = setInterval(tick, JUDGE_WATCH_EVERY_MS);
	return { stop: () => clearInterval(timer), tick };
}
