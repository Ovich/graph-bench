// How long a count under way has left, the one way every "time left" is told (T150): replays and judging, the CLI's try line,
// its show, the bare status and the page alike. Told from the times its records hold, never this process's memory, so a new
// process says the same: the rate as of the last one in (V5-m6), while that is recent. Once none came in for long, since
// the later of the last one in and the line's start, the estimate is stale and not said (D4-2): a count that stands still
// never keeps a time left that does not move.
import type { StageTimeLeft } from "@graph-bench/contracts";
import { plural } from "../../lib/plural";

/** The minutes the rate is read over: items before them are how it went, not how it goes (T148's at-once, slowdowns). */
const RECENT_MS = 5 * 60_000;
/** Fewer in tells no rate. */
const ENOUGH_IN = 2;
/** None in for so long, or three times what each took, and the estimate is stale (D4-2). */
const QUIET_LEAST_MS = 60_000;
const QUIET_TIMES_THE_PACE = 3;

interface TimedCount {
	/** When the stage started: its first replay sent, its judge files drawn. */
	startedAt: number;
	/** When each of its items came in. */
	doneAt: readonly number[];
	toGo: number;
	unit: "replay" | "answer";
	/** Judging, told by its answers: the replays those to go will have judged. */
	replaysToGo?: number;
	/** When the line at work on it began, epoch ms: a line started again is no stale count (C3-3). */
	lineBeganAt?: number;
	/** The same by the records' clock, its items' own: those in before it, an earlier line's, tell nothing of its pace (V8-8). */
	lineRecordedAt?: number;
}

type TimeLeft = StageTimeLeft & { isStale?: true };

const minutesOf = (ms: number) => Math.floor(ms / 60_000);

/** `under a minute left`, `about 4 min left`. */
const timeLeftWords = (leftMs: number): string =>
	leftMs < 60_000
		? "under a minute left"
		: `about ${Math.round(leftMs / 60_000)} min left`;

/** `1.3` under ten a minute, `50` above. */
const rateText = (perMinute: number): string =>
	perMinute < 10
		? String(Math.round(perMinute * 10) / 10)
		: String(Math.round(perMinute));

/** Stale, none in for a minute or three times what each took: `none in for 4 min`; undefined while they come in. */
function staleOf(
	{ startedAt, doneAt, lineBeganAt = 0 }: TimedCount,
	now: number,
): TimeLeft | undefined {
	const lastAt = Math.max(...doneAt);
	const quietMs = now - Math.max(lastAt, lineBeganAt);
	const eachMs = (lastAt - startedAt) / doneAt.length;
	return quietMs >= Math.max(QUIET_LEAST_MS, QUIET_TIMES_THE_PACE * eachMs)
		? {
				words: "no estimate",
				how: `none in for ${minutesOf(quietMs)} min`,
				isStale: true,
			}
		: undefined;
}

/**
 * The time left at the recent rate: items in over the 5 min up to the last one, or since the stage (or the line at work
 * on it, when later) started if that is shorter; nothing before 2 are in; stale, as of `now`, once none came in for long.
 */
export function timeLeftOf(count: TimedCount, now = Date.now()): TimeLeft {
	const { toGo, unit, replaysToGo } = count;
	const stale = count.doneAt.length ? staleOf(count, now) : undefined;
	if (stale) return stale;
	// V8-8: the line's own pace, from its own start
	const startedAt = Math.max(count.startedAt, count.lineRecordedAt ?? 0);
	const doneAt = count.doneAt.filter((at) => at >= startedAt);
	const lastAt = Math.max(...doneAt);
	const from = Math.max(startedAt, lastAt - RECENT_MS);
	const isRecent = from > startedAt;
	const inWindow = doneAt.filter((at) => (isRecent ? at > from : at >= from));
	const spanMs = lastAt - from;
	// V8-8: told by this line's own, said so where an earlier line's are in
	const isLines = doneAt.length < count.doneAt.length;
	if (doneAt.length < ENOUGH_IN || spanMs <= 0)
		return {
			words: "estimating…",
			how: isLines
				? `told once this line has ${ENOUGH_IN} ${unit}s in`
				: `told once ${ENOUGH_IN} ${unit}s are in`,
		};
	const perMinute = (inWindow.length / spanMs) * 60_000;
	const over = isRecent
		? "the last 5 min"
		: isLines
			? "since this line began"
			: "since it started";
	return {
		words: timeLeftWords((toGo / perMinute) * 60_000),
		how:
			replaysToGo === undefined
				? `${plural(toGo, unit)} to go at ${rateText(perMinute)} a minute (${over})`
				: `${plural(replaysToGo, "replay")} to judge, at ${rateText(perMinute)} answers a minute (${over})`,
	};
}

/**
 * What a stage's count adds after it: `, about 4 min left`, replays and judging alike; nothing once stale (D4-2). The rate
 * is said in how it is computed (T150), never in the stage's words, so the line keeps to its width.
 */
export const paceWordsOf = ({ words, isStale }: TimeLeft): string =>
	isStale ? "" : `, ${words}`;

/** How long replays in flight may stand, none in, before the stage says them: slow told from stuck (W-3b). */
const STANDING_MS = 60_000;

/** ` · 2 in flight for 4 min`: the replays out, once none came in for a minute, counted from the last one in (D4-2). */
export function inFlightWords(count: number, quietMs: number): string {
	return count && quietMs >= STANDING_MS
		? ` · ${count} in flight for ${minutesOf(quietMs)} min`
		: "";
}
