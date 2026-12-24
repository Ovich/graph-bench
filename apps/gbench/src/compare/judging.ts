// The judges of an experiment's comparisons: the files that wait, one fresh judge each, handed to whoever leads them. A
// file handed out is not given twice while its judge may still be reading; one that stays unanswered is given again, three
// times in all.
import type { ComparisonRecord, RecordsReader } from "../records";
import { filesWaiting, judgeFilesOf, judgesRead } from "./comparison-state";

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

/** A comparison's files not answered whole yet, its judges' answers read in first; `left`: the answers still to come. */
export function waitingFiles(
	records: RecordsReader,
	record: ComparisonRecord,
): { path: string; left: number }[] {
	judgesRead(records, record);
	return filesWaiting({ files: judgeFilesOf(records, record) }).map(
		({ path, items, answered }) => ({ path, left: items - answered }),
	);
}

/** Every file of an experiment that waits for its judge; of the comparisons `of` alone, when said. */
export const filesToJudge = (
	records: RecordsReader,
	experiment: number,
	of?: readonly number[],
): string[] =>
	newestOf(records, experiment, of).flatMap((record) =>
		waitingFiles(records, record).map(({ path }) => path),
	);

/** D4-9: how many of an experiment's files wait for their judge, by the version each judges, most first. */
export function filesToJudgeByVersion(
	records: RecordsReader,
	experiment: number,
	of?: readonly number[],
): { version: string; files: number }[] {
	const counted = new Map<string, number>();
	for (const record of newestOf(records, experiment, of)) {
		const files = waitingFiles(records, record).length;
		if (files)
			counted.set(record.setup.b, (counted.get(record.setup.b) ?? 0) + files);
	}
	return [...counted]
		.map(([version, files]) => ({ version, files }))
		.sort((one, other) => other.files - one.files);
}

/** The newest comparison of each two versions, those that confirm one apart: an older one is never asked again. */
function newestOf(
	records: RecordsReader,
	experiment: number,
	of?: readonly number[],
): ComparisonRecord[] {
	const newest = new Map<string, ComparisonRecord>();
	for (const record of records.comparisons.of(experiment)) {
		const { a, b, isConfirming } = record.setup;
		newest.set([a, b, isConfirming].join("\n"), record);
	}
	return [...newest.values()].filter(({ n }) => !of || of.includes(n));
}

/** The files free to hand out now, marked as handed. */
export function handOut(
	files: readonly string[],
	handed: HandedOut,
	now: number,
): string[] {
	const free = files.filter((path) => {
		const { at, times } = handed.get(path) ?? { at: 0, times: 0 };
		return times < HANDED_MOST && now - at > JUDGE_READS_MS;
	});
	for (const path of free)
		handed.set(path, { at: now, times: (handed.get(path)?.times ?? 0) + 1 });
	return free;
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
