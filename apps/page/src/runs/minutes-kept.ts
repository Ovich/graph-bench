// How many of the last minutes the Runs page opens on: those last set beside the time, else the fewest.
import { MINUTES_STEP, minutesHolding, type TimeRange } from "./time-range";

const KEPT = "gbench.runs-last-minutes";

export function lastMinutes(): { lastMinutes: number } & TimeRange {
	let kept = 0;
	try {
		kept = Number(localStorage.getItem(KEPT)) || 0;
	} catch {
		// a browser that keeps nothing: the fewest
	}
	return { lastMinutes: minutesHolding(kept || MINUTES_STEP) };
}

export function keepMinutes(minutes: number): void {
	try {
		localStorage.setItem(KEPT, String(minutes));
	} catch {
		// as above
	}
}
