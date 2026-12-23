// What the bench is doing for a project's experiment, one thing at a time: the line that asked waits for it, a second line
// waits its turn, and the same line typed again joins it. Work goes on though its line was cut off; after the bench itself
// ended, the same line starts it again from the records. Only the judge files handed out are stored: a bench started again
// never hands one out again before its judge had its time.
import type { VerbAnswer } from "@graph-bench/contracts";
import type { HandedOut } from "../compare";
import type { VerbContext } from "../lib/verb-handler";
import { type Records, Records as RecordsOf } from "../records";

/** Replays sent and not back yet; how long none came in is the records' (D4-2: a failed one sent again is no return). */
export interface ReplaysInFlight {
	count: number;
	/** The versions they wait on, each once: every server a stalled line names (V8-1). */
	versions: readonly string[];
}

const NONE_IN_FLIGHT: ReplaysInFlight = { count: 0, versions: [] };

interface Underway {
	/** What each line under way or waiting asks, by the line. */
	lines: Map<string, Promise<VerbAnswer>>;
	/** The end of the last one: the next starts after it. */
	last: Promise<unknown>;
	/** What is being done now, in words; a rate limit's next try, epoch ms. */
	doing: string;
	/** Since when `doing` says what it says, epoch ms: words that never move tell a stuck line (C3-4). */
	doingSince: number;
	nextTry?: number;
	/** Replays sent and not back yet (W-3b). */
	replays: ReplaysInFlight;
	/** How the last line ended, and when, until another starts: a judging agent stays for one that did not end done. */
	ended?: {
		line: string;
		exit: VerbAnswer["exit"];
		why: string;
		at: number;
		/** The lines its answer offered next: a refusal's are what the judging agent hands on (V5-10b). */
		next: string[];
	};
	/** The newest comparison there was when what is under way began: a later one is its own. */
	before: number;
	/**
	 * The line under way, as typed, and when it began, epoch ms: a judging agent that asked since is there (C3-4); and by
	 * the records' clock, what its items are timed by: those in before it are an earlier line's (V8-8).
	 */
	began?: { line: string; at: number; recordedAt: number };
	/** When each judge file was handed out: another lead is not given it meanwhile. */
	handed: HandedOut;
	/** The project's records as last asked through: one closed and opened again (an upgrade) is written through the new. */
	records: Records;
	/** When this bench first held the project, epoch ms: a line it finds cut off is waited for so long after (J-1). */
	heldSince: number;
}

/** By project: each checkout has a records object of its own. */
const UNDERWAY = "experiment work";

function underwayIn(records: Records): Underway {
	const underway = RecordsOf.memoryOf<Underway>(records, UNDERWAY, () => ({
		lines: new Map(),
		last: Promise.resolve(),
		doing: "",
		doingSince: 0,
		replays: NONE_IN_FLIGHT,
		before: 0,
		handed: new Map(JSON.parse(records.meta.get(HANDED_OUT_KEY) ?? "[]")),
		records,
		heldSince: Date.now(),
	}));
	underway.records = records;
	return underway;
}

const HANDED_OUT_KEY = "judge_files_handed_out";

/** When a judging agent last asked for files (`gbench judge`), epoch ms: kept in the records, every checkout's lines read it. */
const JUDGE_ASKED_KEY = "judge_asked_at";
/** When `gbench judge` last told its agent to stop (nothing left, or a stop), epoch ms: one that asked since is still in its loop. */
const JUDGE_ENDED_KEY = "judge_ended_at";
/** The line under way, as typed, kept in the records until it ends: a bench that ended under it finds it cut off (J-1). */
const LINE_UNDER_WAY_KEY = "line_under_way";
/** How long after a bench starts a line it finds cut off is waited for: the line typed again rejoins it (J-1). */
const CUT_OFF_WAIT_MS = 10 * 60_000;

export const Work = {
	/** A judging agent is there: `gbench judge` asked now, or still waits. */
	judgeAsked(records: Records): void {
		records.meta.set(JUDGE_ASKED_KEY, String(Date.now()));
	},
	/** When a judging agent last asked, epoch ms; 0 when none ever did. */
	judgeAskedAt: (records: Records): number =>
		Number(records.meta.get(JUDGE_ASKED_KEY) ?? 0),
	/** `gbench judge` told its agent to stop: an ask before it is no agent in its loop any more. */
	judgeToldToEnd(records: Records): void {
		records.meta.set(JUDGE_ENDED_KEY, String(Date.now()));
	},
	/**
	 * J-1: a judging agent still in its loop: it asked within `withinMs` and was not told to stop since, though busy with
	 * its judges of the last wave.
	 */
	isJudgeInLoop: (records: Records, withinMs: number): boolean => {
		const askedAt = Number(records.meta.get(JUDGE_ASKED_KEY) ?? 0);
		const toldAt = Number(records.meta.get(JUDGE_ENDED_KEY) ?? 0);
		return askedAt > toldAt && Date.now() - askedAt < withinMs;
	},
	/**
	 * J-1: the line that was under way when the bench ended, as typed, while none runs and this bench started not long
	 * ago: typed again it goes on and hands out more judge files; undefined otherwise.
	 */
	cutOff: (records: Records): string | undefined => {
		const now = underwayIn(records);
		if (now.lines.size || Date.now() - now.heldSince >= CUT_OFF_WAIT_MS)
			return undefined;
		return records.meta.get(LINE_UNDER_WAY_KEY) || undefined;
	},
	/** `work` done after what is under way, its answer given to every line that asks the same; `key` tells it from another of the same line. */
	done(
		{
			records,
			holdFor,
			clock,
		}: Pick<VerbContext<Records>, "records" | "holdFor" | "clock">,
		line: string,
		work: () => Promise<VerbAnswer>,
		key = "",
	): Promise<VerbAnswer> {
		const now = underwayIn(records);
		const asked = `${line} ${key}`;
		const same = now.lines.get(asked);
		if (same) return same;
		const answer = now.last.then(() => {
			now.ended = undefined;
			now.began = {
				line: line.trim(),
				at: Date.now(),
				recordedAt: clock().getTime(),
			};
			now.records.meta.set(LINE_UNDER_WAY_KEY, line.trim());
			now.before = records.comparisons.newest(1)[0]?.n ?? 0;
			return work();
		});
		now.lines.set(asked, answer);
		now.last = answer.then(
			({ exit, text, next }) => {
				now.ended = {
					line: line.trim(),
					exit,
					why: text.split("\n")[0] as string,
					at: performance.now(),
					next: next ?? [],
				};
			},
			() => {},
		);
		const ended = now.last.then(() => {
			now.lines.delete(asked);
			if (!now.lines.size) {
				now.records.meta.set(LINE_UNDER_WAY_KEY, "");
				now.began = undefined;
				now.doing = "";
				now.replays = NONE_IN_FLIGHT;
			}
		});
		holdFor?.(ended);
		return answer;
	},
	isUnderway: (records: Records): boolean => underwayIn(records).lines.size > 0,
	/** Says what is being done now; read by the judging agent while it waits. */
	says: (records: Records, doing: string, nextTry?: number) => {
		const now = underwayIn(records);
		if (doing !== now.doing) now.doingSince = Date.now();
		now.doing = doing;
		now.nextTry = nextTry;
	},
	/** The replays in flight now, and the versions they wait on. */
	replaysInFlight: (records: Records, inFlight: ReplaysInFlight) => {
		underwayIn(records).replays = inFlight;
	},
	inFlight: (records: Records): ReplaysInFlight => underwayIn(records).replays,
	nextTry: (records: Records): number | undefined =>
		underwayIn(records).nextTry,
	before: (records: Records): number => underwayIn(records).before,
	doing: (records: Records): string => underwayIn(records).doing,
	/** Since when what is being done says what it says, epoch ms. */
	doingSince: (records: Records): number => underwayIn(records).doingSince,
	/** The line under way and when it began; undefined while none runs. */
	began: (records: Records): Underway["began"] => underwayIn(records).began,
	ended: (records: Records): Underway["ended"] => underwayIn(records).ended,
	/** As a bench started anew finds the project: nothing under way, no line ended. */
	forget: (records: Records): void => RecordsOf.forgetMemory(records, UNDERWAY),
	/** When each judge file was handed out; changed, it is kept with `keepHanded`. */
	handed: (records: Records) => underwayIn(records).handed,
	/** The hand-outs written to the records open now: a bench started again never hands one out again before its judge had its time. */
	keepHanded: (records: Records): void => {
		const { handed, records: openNow } = underwayIn(records);
		openNow.meta.set(HANDED_OUT_KEY, JSON.stringify([...handed]));
	},
};
