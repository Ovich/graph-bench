// What the bench is doing for a project's experiment: the line at work. The same line typed again joins it; any other
// begins at once and the one at work is left as it is: it sends and waits for nothing more, what it has out is kept when it
// comes back, and typed again it goes on from the records. Work goes on though its caller was cut off. The judge files
// handed out are stored: a bench started again never hands one out again before its judge had its time.
import { AsyncLocalStorage } from "node:async_hooks";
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

/** A replay sent and not back yet. */
interface ReplayOut {
	/** Its experiment and version. */
	n: number;
	version: string;
	/** Once it came back and what came of it is kept. */
	back: Promise<void>;
}

/** A line at work, until it ends or another is typed. */
interface Line {
	/** What it asks, the line and its key. */
	asked: string;
	answer: Promise<VerbAnswer>;
	isLeft: boolean;
	/** What picks it up, once it knows its version's name: its folder may hold another commit by then. */
	again?: string;
	/** Another line was typed: this one's caller is answered now. */
	leave: () => void;
	/** Resolved when it is left. */
	left: Promise<void>;
}

/** Thrown where a line left stops: nobody reads it, its caller was answered when it was left. */
export class LineLeft extends Error {}

/** The line whose work this is: what one left still says or finds moves nothing of the next. */
const lineOf = new AsyncLocalStorage<Line>();
const isLeft = (): boolean => lineOf.getStore()?.isLeft === true;

interface Underway {
	line?: Line;
	/** What is being done now, in words; a rate limit's next try, epoch ms. */
	doing: string;
	/** Since when `doing` says what it says, epoch ms: words that never move tell a stuck line (C3-4). */
	doingSince: number;
	nextTry?: number;
	/** Replays sent and not back yet, by id (W-3b): those of a line left too, until they are back. */
	out: Map<string, ReplayOut>;
	/** The versions each replay stage has servers up for: a server two of them use outlives the first to end. */
	serving: Set<readonly string[]>;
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
		doing: "",
		doingSince: 0,
		out: new Map(),
		serving: new Set(),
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
/** The comparisons the last line asked the judges of, kept: files of versions left behind are handed to nobody. */
const JUDGED_FOR_KEY = "judged_for_line";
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
		if (now.line || Date.now() - now.heldSince >= CUT_OFF_WAIT_MS)
			return undefined;
		return records.meta.get(LINE_UNDER_WAY_KEY) || undefined;
	},
	/**
	 * `work` begun at once, its answer given to every line that asks the same; `key` tells it from another of the same line.
	 * One at work that asks something else is left; `leftAnswer`: what this line answers when that happens to it.
	 */
	done(
		{
			records,
			holdFor,
			clock,
		}: Pick<VerbContext<Records>, "records" | "holdFor" | "clock">,
		line: string,
		work: () => Promise<VerbAnswer>,
		key = "",
		leftAnswer?: (again: string) => VerbAnswer,
	): Promise<VerbAnswer> {
		const now = underwayIn(records);
		const asked = `${line} ${key}`;
		if (now.line?.asked === asked) return now.line.answer;
		now.line?.leave();
		const typed = line.trim();
		const answer = Promise.withResolvers<VerbAnswer>();
		const left = Promise.withResolvers<void>();
		const own: Line = {
			asked,
			answer: answer.promise,
			isLeft: false,
			left: left.promise,
			leave: () => {
				// read before anything of the next line moves it
				if (leftAnswer) answer.resolve(leftAnswer(own.again ?? typed));
				own.isLeft = true;
				left.resolve();
			},
		};
		now.line = own;
		now.ended = undefined;
		now.doing = "";
		now.doingSince = Date.now();
		now.nextTry = undefined;
		now.began = {
			line: typed,
			at: Date.now(),
			recordedAt: clock().getTime(),
		};
		records.meta.set(LINE_UNDER_WAY_KEY, typed);
		records.meta.set(JUDGED_FOR_KEY, "[]");
		now.before = records.comparisons.newest(1)[0]?.n ?? 0;
		const worked = lineOf.run(own, async () => {
			await Promise.resolve();
			Work.goesOn();
			return work();
		});
		worked.then(answer.resolve, answer.reject);
		const ended = worked
			.then(
				({ exit, text, next }) => {
					if (now.line !== own) return;
					now.ended = {
						line: typed,
						exit,
						why: text.split("\n")[0] as string,
						at: performance.now(),
						next: next ?? [],
					};
				},
				() => {},
			)
			.then(() => {
				if (now.line !== own) return;
				now.records.meta.set(LINE_UNDER_WAY_KEY, "");
				now.line = undefined;
				now.began = undefined;
				now.doing = "";
			});
		// a stop waits for the replays it has out alone, never for its judges
		holdFor?.(ended, false);
		return answer.promise;
	},
	/** Inside a line's work: throws once another line was typed, so that one left does nothing more. */
	goesOn: (): void => {
		if (isLeft()) throw new LineLeft();
	},
	/** The line that picks this one up, by its version's name. */
	pickedUpBy: (again: string): void => {
		const line = lineOf.getStore();
		if (line) line.again = again;
	},
	/** Resolved when the line whose work this is is left; never outside a line. */
	whenLeft: (): Promise<void> =>
		lineOf.getStore()?.left ?? new Promise(() => {}),
	isUnderway: (records: Records): boolean =>
		underwayIn(records).line !== undefined,
	/** Says what is being done now; read by the judging agent while it waits. */
	says: (records: Records, doing: string, nextTry?: number) => {
		if (isLeft()) return;
		const now = underwayIn(records);
		if (doing !== now.doing) now.doingSince = Date.now();
		now.doing = doing;
		now.nextTry = nextTry;
	},
	/** A replay sent: out until the function given back is called, once what came of it is kept. */
	sent: (
		records: Records,
		id: string,
		{ n, version }: Pick<ReplayOut, "n" | "version">,
	): (() => void) => {
		const { out } = underwayIn(records);
		const { promise, resolve } = Promise.withResolvers<void>();
		out.set(id, { n, version, back: promise });
		return () => {
			out.delete(id);
			resolve();
		};
	},
	/** The replays of these versions still out, a line's that was left, back and kept: none is sent twice. */
	back: async (
		records: Records,
		n: number,
		versions: readonly string[],
	): Promise<void> => {
		const its = [...underwayIn(records).out.values()].filter(
			(each) => each.n === n && versions.includes(each.version),
		);
		await Promise.all(its.map(({ back }) => back));
	},
	/** The replays in flight now, and the versions they wait on. */
	inFlight: (records: Records): ReplaysInFlight => {
		const out = [...underwayIn(records).out.values()];
		return {
			count: out.length,
			versions: [...new Set(out.map(({ version }) => version))],
		};
	},
	/** These versions' servers in use, until the function given back is called: it says which no other line uses. */
	serves: (records: Records, versions: readonly string[]) => {
		const { serving } = underwayIn(records);
		serving.add(versions);
		return (): { isLast: boolean; free: string[] } => {
			serving.delete(versions);
			const used = new Set([...serving].flat());
			return {
				isLast: !serving.size,
				free: versions.filter((name) => !used.has(name)),
			};
		};
	},
	/** The line at work asks the judges of these comparisons. */
	judgesFor: (records: Records, comparisons: readonly number[]): void =>
		records.meta.set(JUDGED_FOR_KEY, JSON.stringify(comparisons)),
	/** The comparisons the last line asked the judges of: what is left of others waits for its line; undefined, never kept. */
	judgedFor: (records: Records): number[] | undefined =>
		JSON.parse(records.meta.get(JUDGED_FOR_KEY) || "null") ?? undefined,
	nextTry: (records: Records): number | undefined =>
		underwayIn(records).nextTry,
	before: (records: Records): number => underwayIn(records).before,
	doing: (records: Records): string => underwayIn(records).doing,
	/** Its versions' servers are starting, or its cases checked on them: no replay is sent yet. */
	isBeforeReplays: (records: Records): boolean => {
		const { doing, out } = underwayIn(records);
		return !out.size && /: (starting its server|checking )/.test(doing);
	},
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
