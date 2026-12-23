// What the bench is doing for a project's experiment, one thing at a time: the line that asked waits for it, a second line
// waits its turn, and the same line typed again joins it. Work goes on though its line was cut off; after the bench itself
// ended, the same line starts it again from the records. Only the judge files handed out are stored: a bench started again
// never hands one out again before its judge had its time.
import type { VerbAnswer } from "@graph-bench/contracts";
import type { HandedOut } from "../compare";
import type { VerbContext } from "../lib/verb-handler";
import { type Records, Records as RecordsOf } from "../records";

export interface ReplaysInFlight {
	count: number;
	/** When one last came back, or the first went out, epoch ms. */
	sinceMs: number;
	/** When the line's first went out, epoch ms, and how many came back since: how long each took (W-3). */
	startedMs: number;
	back: number;
}

/** What a line does now, in parts: the versions it works on, what it does with them, and its words after their names. */
export interface WorkUnderway {
	versions: readonly string[];
	activity: "replaying" | "waiting" | "judging";
	/** After the versions' names: `starting its server`, how far the replays are, a rate limit's queue, files to judge. */
	said: string;
}

/** The work under way in words, as the judging agent and the brief say it: `v2, v3: starting its server`. */
const workWordsOf = (work: WorkUnderway | undefined): string =>
	work ? `${work.versions.join(", ")}: ${work.said}` : "";

const NONE_IN_FLIGHT: ReplaysInFlight = {
	count: 0,
	sinceMs: 0,
	startedMs: 0,
	back: 0,
};

interface Underway {
	/** What each line under way or waiting asks, by the line. */
	lines: Map<string, Promise<VerbAnswer>>;
	/** The end of the last one: the next starts after it. */
	last: Promise<unknown>;
	/** What is being done now, none between lines; a rate limit's next try, epoch ms. */
	doing?: WorkUnderway;
	/** Since when `doing` says what it says, epoch ms: words that never move tell a stuck line (C3-4). */
	doingSince: number;
	nextTry?: number;
	/** Replays sent and not back yet, and when one last came back (or the first went out), epoch ms (W-3b). */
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
	/** The line under way, as typed, and when it began, epoch ms: a judging agent that asked since is there (C3-4). */
	began?: { line: string; at: number };
	/** When each judge file was handed out: another lead is not given it meanwhile. */
	handed: HandedOut;
	/** The project's records as last asked through: one closed and opened again (an upgrade) is written through the new. */
	records: Records;
}

/** By project: each checkout has a records object of its own. */
const UNDERWAY = "experiment work";

function underwayIn(records: Records): Underway {
	const underway = RecordsOf.memoryOf<Underway>(records, UNDERWAY, () => ({
		lines: new Map(),
		last: Promise.resolve(),
		doingSince: 0,
		replays: NONE_IN_FLIGHT,
		before: 0,
		handed: new Map(JSON.parse(records.meta.get(HANDED_OUT_KEY) ?? "[]")),
		records,
	}));
	underway.records = records;
	return underway;
}

const HANDED_OUT_KEY = "judge_files_handed_out";

/** When a judging agent last asked for files (`gbench judge`), epoch ms: kept in the records, every checkout's lines read it. */
const JUDGE_ASKED_KEY = "judge_asked_at";

export const Work = {
	/** A judging agent is there: `gbench judge` asked now, or still waits. */
	judgeAsked(records: Records): void {
		records.meta.set(JUDGE_ASKED_KEY, String(Date.now()));
	},
	/** When a judging agent last asked, epoch ms; 0 when none ever did. */
	judgeAskedAt: (records: Records): number =>
		Number(records.meta.get(JUDGE_ASKED_KEY) ?? 0),
	/** `work` done after what is under way, its answer given to every line that asks the same; `key` tells it from another of the same line. */
	done(
		{ records, holdFor }: Pick<VerbContext<Records>, "records" | "holdFor">,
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
			now.began = { line: line.trim(), at: Date.now() };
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
				now.began = undefined;
				now.doing = undefined;
				now.replays = NONE_IN_FLIGHT;
			}
		});
		holdFor?.(ended);
		return answer;
	},
	isUnderway: (records: Records): boolean => underwayIn(records).lines.size > 0,
	/** Says what is being done now; read by the judging agent while it waits. */
	says: (records: Records, doing: WorkUnderway, nextTry?: number) => {
		const now = underwayIn(records);
		if (workWordsOf(doing) !== workWordsOf(now.doing))
			now.doingSince = Date.now();
		now.doing = doing;
		now.nextTry = nextTry;
	},
	/** How many replays are in flight now: one back, or the first out, restarts how long they have stood. */
	replaysInFlight: (records: Records, count: number) => {
		const now = underwayIn(records);
		const was = now.replays;
		const isMoved = count < was.count || !was.count;
		now.replays = {
			count,
			sinceMs: isMoved ? Date.now() : was.sinceMs,
			startedMs: was.startedMs || Date.now(),
			back: was.back + Math.max(0, was.count - count),
		};
	},
	inFlight: (records: Records): ReplaysInFlight => underwayIn(records).replays,
	nextTry: (records: Records): number | undefined =>
		underwayIn(records).nextTry,
	before: (records: Records): number => underwayIn(records).before,
	doing: (records: Records): WorkUnderway | undefined =>
		underwayIn(records).doing,
	/** What is being done now in words, `` between lines. */
	doingWords: (records: Records): string =>
		workWordsOf(underwayIn(records).doing),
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
