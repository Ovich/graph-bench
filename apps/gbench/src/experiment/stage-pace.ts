// How fast a count under way goes, in the words its stage adds after the count: the replays' time left as those in so far
// took (T47, T51). Read each time the stage is, by the count's key: what it was before is kept here, between reads.
import { timeLeftWords } from "./replays-text";

interface Count {
	done: number;
	of: number;
}

/** When each count under way was first seen and what it was then: its time left is told from how fast it went since. */
const starts = new Map<string, { at: number; done: number }>();

/** `, about 4 min left` at the pace since the count was first seen; nothing before it moved. */
export function replaysLeftWords(
	key: string,
	{ done, of }: Count,
	now = Date.now(),
): string {
	const start = starts.get(key);
	if (!start || start.done > done) {
		starts.set(key, { at: now, done });
		return "";
	}
	const moved = done - start.done;
	return moved ? timeLeftWords(((now - start.at) / moved) * (of - done)) : "";
}
