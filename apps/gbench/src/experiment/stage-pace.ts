// How long a count under way has left, the one way every "time left" is told (T150): replays and judging, the CLI's try line,
// its show, the bare status and the page alike. Told from the times its records hold, never this process's memory, so a new
// process says the same; as of the last one in, never of the read, so a read later at the same count says the same (V5-m6).
import type { StageTimeLeft } from "@graph-bench/contracts";
import { plural } from "../lib/plural";
import type { ReplaysInFlight } from "./work";

/** The minutes the rate is read over: items before them are how it went, not how it goes (T148's at-once, slowdowns). */
const RECENT_MS = 5 * 60_000;
/** Fewer in tells no rate. */
const ENOUGH_IN = 2;

interface TimedCount {
	/** When the stage started: its first replay sent, its judge files drawn. */
	startedAt: number;
	/** When each of its items came in. */
	doneAt: readonly number[];
	toGo: number;
	unit: "replay" | "judgment";
}

type TimeLeft = StageTimeLeft & { perMinute?: number };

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

/** The time left at the recent rate: items in over the last 5 min, or since the stage started if that is shorter. */
export function timeLeftOf({
	startedAt,
	doneAt,
	toGo,
	unit,
}: TimedCount): TimeLeft {
	const lastAt = Math.max(...doneAt);
	const from = Math.max(startedAt, lastAt - RECENT_MS);
	const isRecent = from > startedAt;
	const inWindow = doneAt.filter((at) => (isRecent ? at > from : at >= from));
	const spanMs = lastAt - from;
	if (doneAt.length < ENOUGH_IN || spanMs <= 0)
		return {
			words: "estimating…",
			how: `told once ${ENOUGH_IN} ${unit}s are in`,
		};
	const perMinute = (inWindow.length / spanMs) * 60_000;
	return {
		words: timeLeftWords((toGo / perMinute) * 60_000),
		how: `${plural(toGo, unit)} to go at ${rateText(perMinute)} a minute (${isRecent ? "the last 5 min" : "since it started"})`,
		perMinute,
	};
}

/** What a stage's count adds after it: `, about 4 min left`; judging its rate first, `, ~50/min, about 6 min left` (T144). */
export function paceWordsOf(
	{ words, perMinute }: TimeLeft,
	unit: TimedCount["unit"],
): string {
	if (unit === "replay" || perMinute === undefined) return `, ${words}`;
	return `, ${perMinute < 1 ? "under 1/min" : `~${Math.round(perMinute)}/min`}, ${words}`;
}

/** How long replays in flight may stand, none back, before the stage says them: slow told from stuck (W-3b). */
const STANDING_MS = 60_000;

/** ` · 2 in flight for 4 min`: the replays out, once none came back for a minute; nothing before. */
export function inFlightWords(
	{ count, sinceMs }: ReplaysInFlight,
	now = Date.now(),
): string {
	const standingMs = now - sinceMs;
	return count && standingMs >= STANDING_MS
		? ` · ${count} in flight for ${Math.floor(standingMs / 60_000)} min`
		: "";
}
