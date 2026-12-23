// When a stage under way has stalled (W-3, C3-3): none of its replays in, or no judgment in, for far longer than they took,
// never under a floor. Said in the stage's words, bare gbench and the page alike, with what it waits on and the line that
// helps: slow is told from stuck. A replay line stopped for no progress ends on the same words (V8-1).
import { EXIT } from "@graph-bench/contracts";
import { logToInstance } from "../lib/instance-log";
import type { Records } from "../records";
import type { ReplayEnded } from "../replay";
import { REPLAY_RUN_LIMIT_S } from "../replay/consts";
import { inFlightWords } from "./stage-pace";
import { Stopped } from "./stopped";
import type { ReplaysInFlight } from "./work";

/** Judging never stalls sooner: a judging agent's first files can take minutes. */
const JUDGING_FLOOR_MS = 5 * 60_000;
/** Replays say no progress no sooner: a whole graph's replay can take minutes. */
const REPLAYS_FLOOR_MS = 3 * 60_000;
/** ... and no later than this before a replay's run limit, which ends the line: the words come first (C3-3). */
const BEFORE_RUN_LIMIT_MS = 60_000;
/** Stalled past so many times what each one back took. */
const TIMES_THE_PACE = 3;

const minutesOf = (ms: number) => Math.floor(ms / 60_000);

/** A server a replay line waits on: a version with replays in flight, and its log. */
interface StalledServer {
	version: string;
	log: string | undefined;
}

/** A replay stage under way, as its records and the line stand at a read. */
interface ReplaysPace {
	/** Its time left after its count, `, about 4 min left`; "" once stale. */
	leftWords: string;
	inFlight: number;
	/** The servers its replays in flight wait on, else its own version's. */
	servers: readonly StalledServer[];
	/** Its last one in, else when it started, and when its line began, epoch ms: none in since the later of them. */
	lastInMs: number | undefined;
	lineBeganMs: number | undefined;
	/** What each one in took, at the stage's pace so far; 0 with none in. */
	eachMs: number;
}

/** How long none came in: since its last one in, or its line's start when that is later (a line started again). */
export const quietMsOf = (
	lastInMs: number | undefined,
	lineBeganMs: number | undefined,
	now = Date.now(),
): number => now - Math.max(lastInMs ?? 0, lineBeganMs ?? 0);

/**
 * C3-3: none in for so long is no progress: 3 min, or three times what each took when longer, and always a minute before a
 * replay's run limit, so the words are said before the limit ends the line.
 */
export const noProgressAfterMs = (eachMs: number): number =>
	Math.min(
		Math.max(REPLAYS_FLOOR_MS, TIMES_THE_PACE * eachMs),
		REPLAY_RUN_LIMIT_S * 1000 - BEFORE_RUN_LIMIT_MS,
	);

/** `its server's log: <path>`; V8-1: several, each named, `their servers' logs: v1's <path>, original's <path>`. */
function serverLogsWords(servers: readonly StalledServer[]): string {
	const logged = servers.filter(({ log }) => log);
	if (!logged.length) return "";
	if (logged.length === 1) return ` · its server's log: ${logged[0]?.log}`;
	return ` · their servers' logs: ${logged.map(({ version, log }) => `${version}'s ${log}`).join(", ")}`;
}

/**
 * C3-3, V8-1: `no progress for 4 min · its server's log: <path> · 7 in flight`: the minute lines, show, the page, and the
 * line stopped for it say these words alike.
 */
export function noProgressWords({
	quietMs,
	servers,
	inFlight,
}: {
	quietMs: number;
	servers: readonly StalledServer[];
	inFlight: number;
}): string {
	return `no progress for ${minutesOf(quietMs)} min${serverLogsWords(servers)}${inFlight ? ` · ${inFlight} in flight` : ""}`;
}

/**
 * V8-1, C3-3: a server up and answering nothing ends the line as no progress, in the words its minute lines said: how
 * long none came in, every server its replays out wait on with its log, how many are out; what came in is kept. The
 * request's own cause, its internal code with it, goes to the instance's log.
 */
export function noProgressStop(
	records: Records,
	againLine: string,
	stall: {
		error: ReplayEnded;
		quietMs: number;
		versions: readonly string[];
		inFlight: number;
	},
): Stopped {
	logToInstance(
		records.project.recordsFolder,
		new Date(),
		"no progress",
		stall.error.message,
	);
	const servers = stall.versions.map((version) => ({
		version,
		log: records.versions.get(version)?.log,
	}));
	const names = stall.versions.map((version) => `${version}'s`);
	const waitedOn =
		names.length > 1
			? `${names.slice(0, -1).join(", ")} and ${names.at(-1)} servers are up and answer nothing`
			: `${names[0]} server is up and answers nothing`;
	return new Stopped(
		`${noProgressWords({ ...stall, servers })}: ${waitedOn}; what came in is kept, and ${againLine} goes on`,
		[againLine],
		EXIT.noProgress,
	);
}

/** D5-2: a line stopped for no progress, by its cause's words: its next line goes on from where it stopped. */
export const isNoProgressStop = (cause: string): boolean =>
	cause.startsWith("no progress for ");

/**
 * D4-2, V8-1: what a replay stage under way says after its count, as of `now`, every clock read here: C3-3 no progress
 * with its servers' logs and the replays still out, once none came in past `noProgressAfterMs`; before that its time
 * left (none once stale) and W-3b those in flight for as long as none came in. A time left told as of the last one in
 * would stand still, and lie.
 */
export function replaysPaceWords(pace: ReplaysPace, now = Date.now()): string {
	const { inFlight, servers } = pace;
	const quietMs = quietMsOf(pace.lastInMs, pace.lineBeganMs, now);
	if (quietMs >= noProgressAfterMs(pace.eachMs))
		return `, ${noProgressWords({ quietMs, servers, inFlight })}`;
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
	return standingMs < Math.max(JUDGING_FLOOR_MS, TIMES_THE_PACE * eachMs)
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
	{ count }: Pick<ReplaysInFlight, "count">,
	now = Date.now(),
): number | undefined {
	const standingMs = now - doingSince;
	return doingSince && !count && standingMs >= STUCK_MS
		? minutesOf(standingMs)
		: undefined;
}
