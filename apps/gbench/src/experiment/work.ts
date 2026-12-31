// What the bench is doing for a project's experiment: the line at work. The same line typed again joins it; any other
// begins at once and the one at work is left as it is: it sends and waits for nothing more, what it has out is kept when it
// comes back, and typed again it goes on from the records. Work goes on though its caller was cut off. The judge files
// handed out are stored: a bench started again never hands one out again before its judge had its time.
import { AsyncLocalStorage } from "node:async_hooks";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import type { HandedOut } from "../compare";
import type { VerbContext } from "../lib/verb-handler";
import {
	LINE_MARKS,
	type LineStep,
	type Records,
	Records as RecordsOf,
	type RecordsReader,
	type UnderwayNow,
} from "../records";

/** A replay sent and not back yet. */
interface ReplayOut {
	/** Its experiment, its version, its case, and which of the case's it is. */
	n: number;
	version: string;
	caseName: string;
	k: number;
	/** When it was sent, epoch ms. */
	at: number;
	/** Once it came back and what came of it is kept. */
	back: Promise<void>;
}

/** A line at work, until it ends or another is typed. */
interface Line {
	/** What it asks, the line and its key. */
	asked: string;
	/** The commit or the version it was typed for. */
	key: string;
	answer: Promise<VerbAnswer>;
	isLeft: boolean;
	/** What picks it up, once it knows its version's name: its folder may hold another commit by then. */
	again?: string;
	/** The version it works on, once it knows it: its own from then on, while the original's server starts too. */
	version?: string;
	/** Another line was typed, or this one is stopped: its caller is answered now. */
	leave: (isStopped?: boolean) => void;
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
	nextTry?: number;
	step?: LineStep;
	/** The words its line's steps were noted in the Activity by. */
	noted: Set<string>;
	/** The replay sent once one of those out is back. */
	next?: Omit<ReplayOut, "at" | "back">;
	/** Replays sent and not back yet, by id (W-3b): those of a line left too, until they are back. */
	out: Map<string, ReplayOut>;
	/** How many replays this bench ever sent for the project. */
	sent: number;
	/** The callers a line's words reach now, each a line held; and the last thing told while none was. */
	hearing: Set<(line: string) => void>;
	unheard?: string;
	/** The versions each replay stage has servers up for: a server two of them use outlives the first to end. */
	serving: Set<readonly string[]>;
	/** How the last line ended, and when, until another starts: a judging panel stays for one that did not end done. */
	ended?: {
		line: string;
		exit: VerbAnswer["exit"];
		why: string;
		at: number;
		/** The lines its answer offered next: a refusal's are what the judging panel hands on (V5-10b). */
		next: string[];
	};
	/** The newest comparison there was when what is under way began: a later one is its own. */
	before: number;
	/**
	 * The line under way, as typed, and when it began, epoch ms: a judging panel that asked since is there (C3-4); and by
	 * the records' clock, what its items are timed by: those in before it are an earlier line's (V8-8).
	 */
	began?: {
		line: string;
		at: number;
		recordedAt: number;
		/** Its first replay sent, by the records' clock. */
		sentAt?: number;
	};
	/** When each judge file was handed out: another lead is not given it meanwhile. */
	handed: HandedOut;
	/** The project's records as last asked through: one closed and opened again (an upgrade) is written through the new. */
	records: Records;
	/** When this bench first held the project, epoch ms: a line it finds cut off is waited for so long after (J-1). */
	heldSince: number;
}

/** By project, each checkout having a records object of its own; and by the experiment's place, each open one its line. */
const underwayKey = ({ project }: Pick<RecordsReader, "project">): string =>
	`experiment work ${project.place}`;

const nothingUnderway = (
	records: Pick<RecordsReader, "meta">,
): Omit<Underway, "records"> => ({
	doing: "",
	out: new Map(),
	sent: 0,
	hearing: new Set(),
	serving: new Set(),
	noted: new Set(),
	before: 0,
	handed: new Map(JSON.parse(records.meta.get(LINE_MARKS.handedOut) ?? "[]")),
	heldSince: Date.now(),
});

function underwayIn(records: Records): Underway {
	const underway = RecordsOf.memoryOf<Underway>(
		records,
		underwayKey(records),
		() => ({
			...nothingUnderway(records),
			records,
		}),
	);
	underway.records = records;
	return underway;
}

/** What runs in the place, as every view is answered of it. */
const underwayNow = ({
	line,
	doing,
	step,
	nextTry,
	out,
	next,
	before,
	began,
}: Underway): UnderwayNow => ({
	...(line && began
		? {
				line: {
					typed: began.line,
					...(line.version ? { version: line.version } : {}),
				},
			}
		: {}),
	doing,
	...(step ? { step } : {}),
	...(nextTry === undefined ? {} : { nextTry }),
	out: [...out].map(([id, { at }]) => ({ id, at })),
	...(next ? { next } : {}),
	before,
	...(began ? { began } : {}),
});

/** Kept in the records for the page's thread (page-apart#D4): called once what changed is, after the record it speaks of. */
const keepNow = (now: Underway): void =>
	now.records.now.keepLine(now.records.project.place, underwayNow(now));

const stepTo = (now: Underway, what: LineStep["what"]): void => {
	if (now.step?.what !== what) now.step = { what, since: Date.now() };
};

/** What a view shows of it: for a mere reader nothing is under way, and nothing is remembered of its records (F8). */
const underwaySeen = (records: RecordsReader): Omit<Underway, "records"> =>
	RecordsOf.canWrite(records) ? underwayIn(records) : nothingUnderway(records);

/** How long after a bench starts a line it finds cut off is waited for: the line typed again rejoins it (J-1). */
const CUT_OFF_WAIT_MS = 10 * 60_000;

export const Work = {
	/** A judging panel is there: `gbench judge` asked now, or still waits. */
	judgeAsked(records: Records): void {
		records.meta.set(LINE_MARKS.judgeAsked, String(Date.now()));
	},
	/** When a judging panel last asked, epoch ms; 0 when none ever did. */
	judgeAskedAt: (records: Pick<RecordsReader, "meta">): number =>
		Number(records.meta.get(LINE_MARKS.judgeAsked) ?? 0),
	/** Why the panel stopped judging for the line at work, or that its judges are there again. */
	panelStopped(records: Records, why: string | undefined): void {
		records.meta.set(
			LINE_MARKS.panelStopped,
			why === undefined ? "" : JSON.stringify({ at: Date.now(), why }),
		);
	},
	/** An earlier line's is over: this one asks the panel again. */
	panelStoppedWhy: (records: Records): string | undefined => {
		const kept = records.meta.get(LINE_MARKS.panelStopped);
		if (!kept) return undefined;
		const { at, why } = JSON.parse(kept) as { at: number; why: string };
		return at < (Work.began(records)?.at ?? 0) ? undefined : why;
	},
	/** `gbench judge` told its agent to stop: an ask before it is no agent in its loop any more. */
	judgeToldToEnd(records: Records): void {
		records.meta.set(LINE_MARKS.judgeEnded, String(Date.now()));
	},
	/**
	 * J-1: a judging panel still in its loop: it asked within `withinMs` and was not told to stop since, though busy with
	 * its judges of the last wave.
	 */
	isJudgeInLoop: (
		records: Pick<RecordsReader, "meta">,
		withinMs: number,
	): boolean => {
		const askedAt = Number(records.meta.get(LINE_MARKS.judgeAsked) ?? 0);
		const toldAt = Number(records.meta.get(LINE_MARKS.judgeEnded) ?? 0);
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
		return records.meta.get(LINE_MARKS.underWay) || undefined;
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
		leftAnswer?: (again: string, isStopped: boolean) => VerbAnswer,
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
			key,
			answer: answer.promise,
			isLeft: false,
			left: left.promise,
			leave: (isStopped = false) => {
				// read before anything of the next line moves it
				if (leftAnswer)
					answer.resolve(leftAnswer(own.again ?? typed, isStopped));
				own.isLeft = true;
				left.resolve();
			},
		};
		now.line = own;
		now.ended = undefined;
		now.doing = "";
		now.nextTry = undefined;
		now.next = undefined;
		now.step = { what: "getting ready", since: Date.now() };
		now.noted = new Set();
		now.began = {
			line: typed,
			at: Date.now(),
			recordedAt: clock().getTime(),
		};
		records.meta.set(LINE_MARKS.underWay, typed);
		records.meta.set(LINE_MARKS.judgedFor, "[]");
		now.before = records.comparisons.newest(1)[0]?.n ?? 0;
		keepNow(now);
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
				now.records.meta.set(LINE_MARKS.underWay, "");
				now.line = undefined;
				now.began = undefined;
				now.step = undefined;
				now.next = undefined;
				now.doing = "";
				keepNow(now);
			});
		// a stop waits for the replays it has out alone, never for its judges
		holdFor?.(ended, false);
		return answer.promise;
	},
	/** Whether the line at work is on this version, by its name, or by its commit while it has none. */
	isLineOf: (
		records: Records,
		{ name, commit }: { name?: string; commit?: string },
	): boolean => {
		const { line } = underwayIn(records);
		if (!line) return false;
		const its = line.version ? [line.version] : [line.key];
		return its.some((each) => each !== "" && [name, commit].includes(each));
	},
	/** The line at work ended where it is: it sends and asks for nothing more, and its judging panel has nothing left. */
	stop: (records: Records): void => {
		const now = underwayIn(records);
		if (!now.line) return;
		now.line.leave(true);
		now.ended = {
			line: now.began?.line ?? "",
			exit: EXIT.done,
			why: "stopped",
			at: performance.now(),
			next: [],
		};
		now.line = undefined;
		now.began = undefined;
		now.step = undefined;
		now.next = undefined;
		now.nextTry = undefined;
		now.doing = "";
		records.meta.set(LINE_MARKS.underWay, "");
		records.meta.set(LINE_MARKS.judgedFor, "[]");
		keepNow(now);
	},
	/** Inside a line's work: throws once another line was typed, so that one left does nothing more. */
	goesOn: (): void => {
		if (isLeft()) throw new LineLeft();
	},
	/** The version this line works on, and the line that picks it up by that name. */
	worksOn: (records: Records, version: string, again: string): void => {
		const line = lineOf.getStore();
		if (!line) return;
		Object.assign(line, { version, again });
		keepNow(underwayIn(records));
	},
	/** That line, or as it was typed while its version has no name; none outside a line. */
	pickUpLine: (): string | undefined => lineOf.getStore()?.again,
	/** Resolved when the line whose work this is is left; never outside a line. */
	whenLeft: (): Promise<void> =>
		lineOf.getStore()?.left ?? new Promise(() => {}),
	isUnderway: (records: RecordsReader): boolean =>
		underwaySeen(records).line !== undefined,
	/** Says what is being done now; read by the judging panel while it waits. */
	says: (records: Records, doing: string, nextTry?: number) => {
		if (isLeft()) return;
		const now = underwayIn(records);
		now.doing = doing;
		now.nextTry = nextTry;
		keepNow(now);
	},
	/** Told at once to whoever holds a line; with no one there, kept for the next line's answer. */
	tells: (records: Records, text: string): void => {
		const now = underwayIn(records);
		now.unheard = now.hearing.size ? undefined : text;
		for (const say of now.hearing) say(text);
	},
	/** A caller holds a line, until the function given back is called: its answer then takes what nobody heard. */
	heardBy: ({
		records,
		say,
		notes,
	}: Pick<VerbContext<Records>, "records" | "say" | "notes">): (() => void) => {
		const now = underwayIn(records);
		if (say) now.hearing.add(say);
		return () => {
			if (say) now.hearing.delete(say);
			if (!notes || !now.unheard) return;
			notes.unshift(now.unheard);
			now.unheard = undefined;
		};
	},
	/** What the line at work does from now on; its time counts from the first word of it. */
	steps: (records: Records, what: LineStep["what"]): void => {
		if (isLeft()) return;
		const now = underwayIn(records);
		stepTo(now, what);
		keepNow(now);
	},
	/** Whether a line works and these words of its steps are its first: the Activity says each once a line. */
	isFirstNote: (records: Records, words: string): boolean => {
		const { line, noted } = underwayIn(records);
		if (isLeft() || !line || noted.has(words)) return false;
		noted.add(words);
		return true;
	},
	step: (records: RecordsReader): LineStep | undefined =>
		underwaySeen(records).step,
	/** Which replay goes once one of those out is back; none, all are sent. */
	goesNext: (records: Records, next: Underway["next"]): void => {
		if (isLeft()) return;
		const now = underwayIn(records);
		now.next = next;
		keepNow(now);
	},
	next: (records: RecordsReader): Underway["next"] =>
		underwaySeen(records).next,
	/** The replays sent and not back yet. */
	outNow: (records: RecordsReader): ReplayOut[] => [
		...underwaySeen(records).out.values(),
	],
	/** A replay sent: out until the function given back is called, once what came of it is kept. */
	sent: (
		records: Records,
		id: string,
		each: Omit<ReplayOut, "at" | "back">,
	): (() => void) => {
		const now = underwayIn(records);
		const { out, began } = now;
		now.sent++;
		if (!isLeft()) stepTo(now, "replaying");
		if (began) began.sentAt ??= began.recordedAt + Date.now() - began.at;
		const { promise, resolve } = Promise.withResolvers<void>();
		out.set(id, { ...each, at: Date.now(), back: promise });
		keepNow(now);
		return () => {
			out.delete(id);
			// through the records what came of it was just kept in
			keepNow(underwayIn(records));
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
	/** How many were ever sent: more after a line than before it, that line sent some. */
	sentCount: (records: Records): number => underwayIn(records).sent,
	/** How many replays are in flight now. */
	inFlight: (records: RecordsReader): number => underwaySeen(records).out.size,
	/** When the oldest of them was sent, epoch ms; undefined with none out. */
	inFlightSince: (records: RecordsReader): number | undefined => {
		const sentAt = [...underwaySeen(records).out.values()].map(({ at }) => at);
		return sentAt.length ? Math.min(...sentAt) : undefined;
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
	/** A line has versions' servers in use. */
	isServing: (records: Records): boolean =>
		underwayIn(records).serving.size > 0,
	/** The line at work asks the judges of these comparisons. */
	judgesFor: (records: Records, comparisons: readonly number[]): void => {
		records.meta.set(LINE_MARKS.judgedFor, JSON.stringify(comparisons));
		Work.steps(records, "judging");
	},
	/** The comparisons the last line asked the judges of: what is left of others waits for its line; undefined, never kept. */
	judgedFor: (records: RecordsReader): number[] | undefined =>
		JSON.parse(records.meta.get(LINE_MARKS.judgedFor) || "null") ?? undefined,
	nextTry: (records: RecordsReader): number | undefined =>
		underwaySeen(records).nextTry,
	before: (records: RecordsReader): number => underwaySeen(records).before,
	/** Changes with what is at work, its step, and which replays are out. */
	markOf: (records: RecordsReader): string => {
		const { line, step, next, out } = underwaySeen(records);
		return [
			line !== undefined,
			step?.what,
			step?.since,
			...out.keys(),
			next && [next.version, next.caseName, next.k],
		].join(" ");
	},
	doing: (records: RecordsReader): string => underwaySeen(records).doing,
	/** The versions the line at work names now, `v2, original: 3 of 18 …`, and the one it works on; none while it knows none. */
	namedNow: (records: RecordsReader): string[] => {
		const { line, doing } = underwaySeen(records);
		if (!line) return [];
		const named = (doing.split(": ")[0] ?? "").split(", ");
		return [...new Set([...named, line.version ?? ""])].filter(Boolean);
	},
	isOn: (records: RecordsReader, version: string): boolean =>
		Work.namedNow(records).includes(version),
	/** Its versions' servers are starting: no replay is sent yet. */
	isBeforeReplays: (records: RecordsReader): boolean => {
		const { doing, out } = underwaySeen(records);
		return !out.size && /: starting its server/.test(doing);
	},
	/** The line at work is the one that confirms a version. */
	isConfirming: (records: RecordsReader): boolean =>
		/ finish .*--confirm/.test(underwaySeen(records).began?.line ?? ""),
	/** The line under way and when it began; undefined while none runs. */
	began: (records: RecordsReader): Underway["began"] =>
		underwaySeen(records).began,
	ended: (records: Records): Underway["ended"] => underwayIn(records).ended,
	/** As a bench started anew finds the project: nothing under way, no line ended. */
	forget: (records: Records): void => {
		RecordsOf.forgetMemory(records, underwayKey(records));
		records.now.keepLine(records.project.place, undefined);
	},
	/** When each judge file was handed out; changed, it is kept with `keepHanded`. */
	handed: (records: RecordsReader) => underwaySeen(records).handed,
	/** The hand-outs written to the records open now: a bench started again never hands one out again before its judge had its time. */
	keepHanded: (records: Records): void => {
		const { handed, records: openNow } = underwayIn(records);
		openNow.meta.set(LINE_MARKS.handedOut, JSON.stringify([...handed]));
	},
};
