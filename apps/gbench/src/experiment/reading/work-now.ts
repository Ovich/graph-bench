// What an experiment's line does now, as whoever only shows it reads it: from the records (page-apart#D4), where `Work`
// keeps each change as it makes it. Nothing is decided from here: the machinery asks `Work`, what it holds in memory.
import {
	LINE_MARKS,
	type LineStep,
	type RecordsReader,
	type UnderwayNow,
} from "../../records/reader";

/** What is told where nothing runs, or where no bench is up to run it. */
const NOTHING: UnderwayNow = { doing: "", out: [], before: 0 };

const nowIn = (records: RecordsReader): UnderwayNow =>
	records.now.line(records.project.place) ?? NOTHING;

/** A replay sent and not back yet. */
interface ReplayOut {
	n: number;
	version: string;
	caseName: string;
	k: number;
	/** When it was sent, epoch ms. */
	at: number;
}

/** By its id, `exp:<n>/<case>/<version>/<k>` (`replayIdOf`). */
function replayOut({ id, at }: UnderwayNow["out"][number]): ReplayOut[] {
	const [, n, caseName, version, k] =
		/^exp:(\d+)\/(.+)\/([^/]+)\/(\d+)$/.exec(id) ?? [];
	return caseName && version
		? [{ n: Number(n), caseName, version, k: Number(k), at }]
		: [];
}

export const WorkNow = {
	isUnderway: (records: RecordsReader): boolean =>
		nowIn(records).line !== undefined,
	doing: (records: RecordsReader): string => nowIn(records).doing,
	step: (records: RecordsReader): LineStep | undefined => nowIn(records).step,
	/** The line under way and when it began; undefined while none runs. */
	began: (records: RecordsReader): UnderwayNow["began"] => nowIn(records).began,
	/** A rate limit's next try, epoch ms. */
	nextTry: (records: RecordsReader): number | undefined =>
		nowIn(records).nextTry,
	/** The newest comparison there was when it began. */
	before: (records: RecordsReader): number => nowIn(records).before,
	/** The replays sent and not back yet. */
	outNow: (records: RecordsReader): ReplayOut[] =>
		nowIn(records).out.flatMap(replayOut),
	/** Which replay goes once one of those out is back; none, all are sent. */
	next: (records: RecordsReader): UnderwayNow["next"] => nowIn(records).next,
	/** How many replays are in flight now. */
	inFlight: (records: RecordsReader): number => nowIn(records).out.length,
	/** When the oldest of them was sent, epoch ms; undefined with none out. */
	inFlightSince: (records: RecordsReader): number | undefined => {
		const sentAt = nowIn(records).out.map(({ at }) => at);
		return sentAt.length ? Math.min(...sentAt) : undefined;
	},
	/** The versions the line at work names now, `v2, original: 3 of 18 …`, and the one it works on; none while it knows none. */
	namedNow: (records: RecordsReader): string[] => {
		const { line, doing } = nowIn(records);
		if (!line) return [];
		const named = (doing.split(": ")[0] ?? "").split(", ");
		return [...new Set([...named, line.version ?? ""])].filter(Boolean);
	},
	isOn: (records: RecordsReader, version: string): boolean =>
		WorkNow.namedNow(records).includes(version),
	/** Its versions' servers are starting: no replay is sent yet. */
	isBeforeReplays: (records: RecordsReader): boolean => {
		const { doing, out } = nowIn(records);
		return !out.length && /: starting its server/.test(doing);
	},
	/** The line at work is the one that confirms a version. */
	isConfirming: (records: RecordsReader): boolean =>
		/ finish .*--confirm/.test(nowIn(records).began?.line ?? ""),
	/** Changes with what is at work, its step, and which replays are out. */
	markOf: (records: RecordsReader): string => {
		const { line, step, next, out } = nowIn(records);
		return [
			line !== undefined,
			step?.what,
			step?.since,
			...out.map(({ id }) => id),
			next && [next.version, next.caseName, next.k],
		].join(" ");
	},
	/** The comparisons the last line asked the judges of: what is left of others waits for its line; undefined, never kept. */
	judgedFor: (records: RecordsReader): number[] | undefined =>
		JSON.parse(records.meta.get(LINE_MARKS.judgedFor) || "null") ?? undefined,
	/** When a judging panel last asked, epoch ms; 0 when none ever did. */
	judgeAskedAt: (records: Pick<RecordsReader, "meta">): number =>
		Number(records.meta.get(LINE_MARKS.judgeAsked) ?? 0),
	/**
	 * J-1: a judging panel still in its loop: it asked within `withinMs` and was not told to stop since, though busy with
	 * its judges of the last wave.
	 */
	isJudgeInLoop: (
		records: Pick<RecordsReader, "meta">,
		withinMs: number,
	): boolean => {
		const askedAt = WorkNow.judgeAskedAt(records);
		const toldAt = Number(records.meta.get(LINE_MARKS.judgeEnded) ?? 0);
		return askedAt > toldAt && Date.now() - askedAt < withinMs;
	},
};
