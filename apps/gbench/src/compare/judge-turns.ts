// A judge file's turns: handed to one fresh judge at a time, never twice while its judge may still be reading; one that
// stays unanswered is given again, three times in all, then given up.
import {
	type ComparisonRecord,
	LINE_MARKS,
	type RecordsReader,
} from "../records";

/** How long a judge has with a file before another is asked. */
const JUDGE_READS_MS = 10 * 60_000;

/** A file handed out so often with no answer that can be read is given up: another judge would do no better. */
const HANDED_MOST = 3;

/** When each file was last handed out, how often, and whether a line has ended saying it is given up; by path. */
export type HandedOut = Map<
	string,
	{ at: number; times: number; isSaid?: true }
>;

/** Whether its last judge had its time, and no other is to be asked. */
export const isGivenUp = (
	path: string,
	handed: HandedOut,
	now: number,
): boolean => {
	const { at, times, isSaid } = handed.get(path) ?? { at: 0, times: 0 };
	return isSaid ?? (times >= HANDED_MOST && now - at > JUDGE_READS_MS);
};

/** Whether a file may be handed out now: no judge has it, and it was not handed out too often. */
export const isFree = (
	path: string,
	handed: HandedOut,
	now: number,
): boolean => {
	const { at, times } = handed.get(path) ?? { at: 0, times: 0 };
	return times < HANDED_MOST && now - at > JUDGE_READS_MS;
};

/** The files free to hand out now, marked as handed. */
export function handOut(
	files: readonly string[],
	handed: HandedOut,
	now: number,
): string[] {
	const free = files.filter((path) => isFree(path, handed, now));
	for (const path of free)
		handed.set(path, { at: now, times: (handed.get(path)?.times ?? 0) + 1 });
	return free;
}

/** The files out handed back, their judges gone without an answer: free at once, that turn not counted. */
export function handBack(
	files: readonly string[],
	handed: HandedOut,
	now: number,
): void {
	for (const path of files)
		if (isOut(path, handed, now))
			handed.set(path, { at: 0, times: (handed.get(path)?.times ?? 1) - 1 });
}

/** Whether a judge has it now: handed out, and its judge's time not over. A lease past it is free, whoever took it. */
export const isOut = (
	path: string,
	handed: HandedOut,
	now: number,
): boolean => {
	const { at, times } = handed.get(path) ?? { at: 0, times: 0 };
	return times > 0 && now - at <= JUDGE_READS_MS;
};

/** Each file's turns, as the records keep them. */
export const handedIn = ({ meta }: Pick<RecordsReader, "meta">): HandedOut =>
	new Map(JSON.parse(meta.get(LINE_MARKS.handedOut) || "[]"));

/**
 * SH-13: the judge files of a comparison whose answers are still to come, by path: the last line asked its judges of
 * them, and none is given up. What a version left behind lacks comes no more.
 */
export function filesToCome(
	records: Pick<RecordsReader, "meta">,
	{ n, setup }: ComparisonRecord,
): ReadonlySet<string> {
	const judgedFor: number[] =
		JSON.parse(records.meta.get(LINE_MARKS.judgedFor) || "null") ?? [];
	if (!judgedFor.includes(n)) return new Set();
	const handed = handedIn(records);
	const now = Date.now();
	return new Set(
		setup.files
			.map(({ path }) => path)
			.filter((path) => !isGivenUp(path, handed, now)),
	);
}
