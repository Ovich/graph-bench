// How fast a count under way goes, in the words its stage adds after the count: the replays' time left as those in so far
// took (T47, T51); judging's rate and time left over its last few minutes of answers (T144). Read each time the stage is,
// by the count's key: its moves are kept here, between reads. Told as of the count's last move, never of the read: the
// page's overview, kept until the records change, and the CLI's line read later say the same at the same count (V5-m6).
import { timeLeftWords } from "./replays-text";
import type { ReplaysInFlight } from "./work";

interface Count {
	done: number;
	of: number;
}

/** A count as first seen at a value. */
interface Move {
	at: number;
	done: number;
}

/** The minutes judging's rate is read over: answers before them are how it went, not how it goes. */
const JUDGING_WINDOW_MS = 5 * 60_000;
/** Enough to tell a rate: answers over at least a minute, and at least five of them. */
const ENOUGH_MS = 60_000;
const ENOUGH_ANSWERS = 5;

/** Each count's moves, as first seen, by its key. */
const movesByCount = new Map<string, Move[]>();

/** The count's moves so far, this one added if it moved; a count started again from fewer is a new count. */
function movesOf(key: string, done: number, now: number): Move[] {
	const kept = movesByCount.get(key) ?? [];
	const moves = (kept.at(-1)?.done ?? done) > done ? [] : kept;
	if (moves.at(-1)?.done !== done) moves.push({ at: now, done });
	movesByCount.set(key, moves);
	return moves;
}

/** `, about 4 min left` at the pace since the count was first seen, to its last move; nothing before it moved. */
export function replaysLeftWords(
	key: string,
	{ done, of }: Count,
	now = Date.now(),
): string {
	const moves = movesOf(key, done, now);
	const [first, last] = [moves[0] as Move, moves.at(-1) as Move];
	const moved = last.done - first.done;
	return moved
		? timeLeftWords(((last.at - first.at) / moved) * (of - done))
		: "";
}

/**
 * `, ~50/min, about 6 min left`: judging's rate over the few minutes to its last answer, and the time left at it; nothing
 * until a minute and five answers tell it, never a wild number.
 */
export function judgingPaceWords(
	key: string,
	{ done, of }: Count,
	now = Date.now(),
): string {
	const moves = movesOf(key, done, now);
	const last = moves.at(-1) as Move;
	while (
		moves.length > 1 &&
		(moves[0] as Move).at < last.at - JUDGING_WINDOW_MS
	)
		moves.shift();
	const first = moves[0] as Move;
	const answers = last.done - first.done;
	const spanMs = last.at - first.at;
	if (answers < ENOUGH_ANSWERS || spanMs < ENOUGH_MS) return "";
	const perMinute = (answers / spanMs) * 60_000;
	const rate = perMinute < 1 ? "under 1/min" : `~${Math.round(perMinute)}/min`;
	return `, ${rate}${timeLeftWords(((of - done) / perMinute) * 60_000)}`;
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
