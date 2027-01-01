// A judge file's turns: handed to one fresh judge at a time, never twice while its judge may still be reading; one that
// stays unanswered is given again, three times in all, then given up.
import {
	type ComparisonRecord,
	LINE_MARKS,
	type RecordsReader,
} from "../../records/reader";

/** How long a judge has with a file before another is asked. */
const JUDGE_READS_MS = 10 * 60_000;

/** A file handed out so often with no answer that can be read is given up: another judge would do no better. */
const HANDED_MOST = 3;

/** When each file was last handed out, how often, and whether a line has ended saying it is given up; by path. */
export type HandedOut = Map<string, Turns>;

interface Turns {
	at: number;
	times: number;
	isSaid?: true;
}

/** Each file's turns as the records keep them, shared by everyone who reads them. */
type HandedSoFar = ReadonlyMap<string, Turns>;

/** Whether its last judge had its time, and no other is to be asked. */
export const isGivenUp = (
	path: string,
	handed: HandedSoFar,
	now: number,
): boolean => {
	const { at, times, isSaid } = handed.get(path) ?? { at: 0, times: 0 };
	return isSaid ?? (times >= HANDED_MOST && now - at > JUDGE_READS_MS);
};

/** Whether a file may be handed out now: no judge has it, and it was not handed out too often. */
export const isFree = (
	path: string,
	handed: HandedSoFar,
	now: number,
): boolean => {
	const { at, times } = handed.get(path) ?? { at: 0, times: 0 };
	return times < HANDED_MOST && now - at > JUDGE_READS_MS;
};

/** Whether a judge has it now: handed out, and its judge's time not over. A lease past it is free, whoever took it. */
export const isOut = (
	path: string,
	handed: HandedSoFar,
	now: number,
): boolean => {
	const { at, times } = handed.get(path) ?? { at: 0, times: 0 };
	return times > 0 && now - at <= JUDGE_READS_MS;
};

type TurnsListed = readonly [path: string, turns: Turns][];

const NONE_HANDED: HandedSoFar = new Map();

/** By the list as the records hold it parsed: months of files, asked of for each of an experiment's. */
const turnsByFile = new WeakMap<TurnsListed, HandedSoFar>();

/** Each file's turns, as the records keep them. */
export function handedIn({ meta }: Pick<RecordsReader, "meta">): HandedSoFar {
	const listed = meta.parsed(LINE_MARKS.handedOut) as TurnsListed | undefined;
	if (!listed) return NONE_HANDED;
	const known = turnsByFile.get(listed) ?? new Map(listed);
	turnsByFile.set(listed, known);
	return known;
}

/** The comparisons the last line asked the judges of; undefined, never kept. */
export const lastJudgedFor = ({
	meta,
}: Pick<RecordsReader, "meta">): number[] | undefined =>
	JSON.parse(meta.get(LINE_MARKS.judgedFor) || "null") ?? undefined;

/**
 * SH-13: the judge files of a comparison whose answers are still to come, by path: the last line asked its judges of
 * them, and none is given up. What a version left behind lacks comes no more.
 */
export function filesToCome(
	records: Pick<RecordsReader, "meta">,
	{ n, setup }: ComparisonRecord,
): ReadonlySet<string> {
	if (!lastJudgedFor(records)?.includes(n)) return new Set();
	const handed = handedIn(records);
	const now = Date.now();
	return new Set(
		setup.files
			.map(({ path }) => path)
			.filter((path) => !isGivenUp(path, handed, now)),
	);
}
