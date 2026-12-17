// The judges' answers recorded as each file comes in (compare-verb#readJudgesNow): the page fills in as judges finish.

import { readJudgesNow } from "../compare/compare-verb";
import type { InstanceContext } from "./verb-routes";

export const JUDGE_WATCH_EVERY_MS = 5_000;

export function startJudgeWatch(context: InstanceContext) {
	const seen = new Map<number, string>();
	const tick = () => {
		try {
			readJudgesNow(context, seen);
		} catch {
			// a file being written, read half: the next tick reads it whole
		}
	};
	const timer = setInterval(tick, JUDGE_WATCH_EVERY_MS);
	return { stop: () => clearInterval(timer), tick };
}
