// Where the work paused between two ideas, read from their own times: rounds sent a few minutes apart are one stretch of
// work, and a gap much longer than the longest inside a stretch parts two of them.
import type { IdeaRow } from "./idea-rows";

const MINUTE = 60_000;
/** Sends closer than this are the same moment of work: how much closer says nothing. */
const SAME_MOMENT = 2 * MINUTE;
/** A pause is at least this many times the longest gap inside a stretch. */
const LONGER = 3;
/** Lines for at most one gap in this many: between nearly every row they part nothing. */
const ONE_IN = 3;

/** The shortest gap that is a pause among these; undefined when no length stands apart from the rest. */
export function pauseFrom(gaps: number[]): number | undefined {
	const sorted = gaps
		.map((gap) => Math.max(gap, SAME_MOMENT))
		.sort((a, b) => a - b);
	const first = sorted.findIndex(
		(gap, at) =>
			at > 0 &&
			gap >= LONGER * (sorted[at - 1] as number) &&
			(sorted.length - at) * ONE_IN <= sorted.length,
	);
	return first === -1 ? undefined : sorted[first];
}

/** By the key of the row under it, the time between it and the row above, where the work paused. */
export function pausesOf(rows: IdeaRow[]): Map<string, number> {
	// what waits for the person and what was kept stand first whatever their time: they are in no stretch
	const inTime = rows.filter(
		(row) =>
			row.idea &&
			!["the human's call", "to confirm", "kept"].includes(
				row.idea.standing ?? "",
			),
	);
	const gaps = inTime
		.slice(1)
		.map((row, at): [string, number] => [
			row.key,
			Date.parse((inTime[at] as IdeaRow).at) - Date.parse(row.at),
		]);
	const from = pauseFrom(gaps.map(([, gap]) => gap));
	return new Map(from ? gaps.filter(([, gap]) => gap >= from) : []);
}

/** `15 min`, `2 h 10 min`, `3 days`: how long work went on, or paused. */
export function workSpanWordsOf(ms: number): string {
	const minutes = Math.round(ms / MINUTE);
	if (minutes < 60) return `${minutes} min`;
	const hours = Math.floor(minutes / 60);
	if (hours >= 48) return `${Math.round(hours / 24)} days`;
	return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
}
