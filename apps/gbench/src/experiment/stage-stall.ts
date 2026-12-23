// When a stage under way has stalled (W-3): none of its replays back, or no judgment in, for far longer than they took,
// never under a floor. Said in the stage's words, bare gbench and the page alike, with what it waits on and the line that
// helps: slow is told from stuck.
import type { ReplaysInFlight } from "./work";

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

/**
 * C3-3: `, no progress for 8 min · its server's log: <path>`, said in place of a time left once a replay stage under way,
 * none in flight, has had none in for 5 min: as of its last one in, or of its line's start when that is later (a line
 * started again after a killed bench). A time left told as of the last one in would stand still, and lie.
 */
export function noProgressWords(
	lastInMs: number | undefined,
	lineBeganMs: number | undefined,
	serverLog: string | undefined,
	now = Date.now(),
): string | undefined {
	const standingMs = now - Math.max(lastInMs ?? 0, lineBeganMs ?? 0);
	return standingMs >= FLOOR_MS
		? `, no progress for ${minutesOf(standingMs)} min${serverLog ? ` · its server's log: ${serverLog}` : ""}`
		: undefined;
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
