// How a count under way is going, the one way it is told: replays and judging, the CLI's try line, its show, the bare status
// and the page alike. Its time left (T150), told from the times its records hold, never this process's memory, so a new
// process says the same; as of the last one in, never of the read, so a read later at the same count says the same (V5-m6).
// Its replays in flight a minute with none back (W-3b), and whether it has stalled (W-3): none of its replays back, or no
// judgment in, for far longer than they took, never under a floor, with what it waits on and the line that helps: slow is
// told from stuck.
import type { StageTimeLeft } from "@graph-bench/contracts";
import { plural } from "../lib/plural";
import type { ReplaysInFlight } from "./line-queue";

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

/**
 * What a stage's count adds after it: `, about 4 min left`, replays and judging alike; the rate is said in how it is
 * computed (T150), never in the stage's words, so the line keeps to its width.
 */
export const paceWordsOf = ({ words }: TimeLeft): string => `, ${words}`;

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

/** Never stalled sooner: a whole graph's replay, or a judging agent's first files, can take minutes. */
const FLOOR_MS = 5 * 60_000;
/** Stalled past so many times what each replay back took. */
const TIMES_THE_PACE = 3;

const minutesOf = (ms: number) => Math.floor(ms / 60_000);

/** ` · stalled 16 min on v7's server: gbench doctor`: none back for three times what each took, and never under 5 min. */
export function replaysStalledWords(
	{ count, sinceMs, startedMs, back }: ReplaysInFlight,
	server: string,
	now = Date.now(),
): string | undefined {
	const eachMs = back ? (sinceMs - startedMs) / back : 0;
	const standingMs = now - sinceMs;
	return count && standingMs >= Math.max(FLOOR_MS, TIMES_THE_PACE * eachMs)
		? ` · stalled ${minutesOf(standingMs)} min on ${server}'s server: gbench doctor`
		: undefined;
}

/**
 * ` · stalled 6 min on the judging agent: gbench judge`, as of the count's last move: none in for three times what each
 * judgment took at its recent rate (T150's `perMinute`), and never under 5 min; none where the records hold no time.
 */
export function judgingStalledWords(
	since: string | undefined,
	now = Date.now(),
	perMinute?: number,
): string {
	if (since === undefined) return "";
	const eachMs = perMinute ? 60_000 / perMinute : 0;
	const standingMs = now - Date.parse(since);
	return standingMs < Math.max(FLOOR_MS, TIMES_THE_PACE * eachMs)
		? ""
		: ` · stalled ${minutesOf(standingMs)} min on the judging agent: gbench judge`;
}

/** A line's words unmoved so long, nothing in flight, is stuck, not slow: no server start takes it (C3-4). */
const STUCK_MS = 10 * 60_000;

/**
 * C3-4: how many minutes a line has been stuck on what it says, nothing in flight (its server's start looping, or the server
 * stopped); undefined while it moves, or has stood under 10 min.
 */
export function stuckMinutes(
	doingSince: number,
	{ count }: ReplaysInFlight,
	now = Date.now(),
): number | undefined {
	const standingMs = now - doingSince;
	return doingSince && !count && standingMs >= STUCK_MS
		? minutesOf(standingMs)
		: undefined;
}
