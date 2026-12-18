// The judges' answers recorded as each file comes in (node-replay §3 compare, kept as at the tag): the page fills in as
// judges finish; `compare` and `show compare:<n>` stay the reads of the verdict.
import { Compare } from "../compare";
import type { InstanceContext } from "./verb-routes";

export const JUDGE_WATCH_EVERY_MS = 5_000;

export function startJudgeWatch(context: InstanceContext) {
	const tick = () => {
		try {
			return Compare.readJudgesNow(context.records);
		} catch {
			// a file being written, read half: the next tick reads it whole
			return [];
		}
	};
	const timer = setInterval(tick, JUDGE_WATCH_EVERY_MS);
	return { stop: () => clearInterval(timer), tick };
}
