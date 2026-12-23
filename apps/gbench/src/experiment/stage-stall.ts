// When a stage under way has stalled (W-3, C3-3): none of its replays in, or no judgment in, for far longer than they took,
// never under a floor. Said in the stage's words, bare gbench and the page alike, with what it waits on and the line that
// helps: slow is told from stuck.
import { inFlightWords } from "./stage-pace";
import type { ReplaysInFlight } from "./work";

/** Never stalled sooner: a whole graph's replay, or a judging agent's first files, can take minutes. */
const FLOOR_MS = 5 * 60_000;
/** Stalled past so many times what each replay back took. */
const TIMES_THE_PACE = 3;

const minutesOf = (ms: number) => Math.floor(ms / 60_000);

/** A replay stage under way, as its records and the line stand at a read. */
export interface ReplaysPace {
	/** Its time left after its count, `, about 4 min left`; "" once stale. */
	leftWords: string;
	inFlight: number;
	/** Its last one in, else when it started, and when its line began, epoch ms: none in since the later of them. */
	lastInMs: number | undefined;
	lineBeganMs: number | undefined;
	/** What each one in took, at the stage's pace so far; 0 with none in. */
	eachMs: number;
	serverLog: string | undefined;
}

/**
 * D4-2, V8-1: what a replay stage under way says after its count, as of `now`, every clock read here: C3-3 no progress
 * with its server's log once none came in for three times what each took, never under 5 min, the replays still out
 * counted after it; before that its time left (none once stale) and W-3b those in flight for as long as none came in.
 */
export function replaysPaceWords(pace: ReplaysPace, now = Date.now()): string {
	const { inFlight, lastInMs, lineBeganMs } = pace;
	const still = noProgressWords(
		lastInMs,
		lineBeganMs,
		pace.serverLog,
		now,
		pace.eachMs,
	);
	if (still) return `${still}${inFlight ? ` · ${inFlight} in flight` : ""}`;
	const quietMs = now - Math.max(lastInMs ?? 0, lineBeganMs ?? 0);
	return pace.leftWords + inFlightWords(inFlight, quietMs);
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
 * C3-3: `, no progress for 8 min · its server's log: <path>`, said in place of a time left once a replay stage under way
 * has had none in for 5 min, or three times what each took when that is longer: as of its last one in, or of its line's
 * start when that is later (a line started again after a killed bench). A time left told as of the last one in would
 * stand still, and lie.
 */
export function noProgressWords(
	lastInMs: number | undefined,
	lineBeganMs: number | undefined,
	serverLog: string | undefined,
	now = Date.now(),
	eachMs = 0,
): string | undefined {
	const standingMs = now - Math.max(lastInMs ?? 0, lineBeganMs ?? 0);
	return standingMs >= Math.max(FLOOR_MS, TIMES_THE_PACE * eachMs)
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
