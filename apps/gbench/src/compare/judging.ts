// The judges of an experiment's comparisons: the files that wait, one fresh judge each, handed to whoever leads them
// (`judge-turns.ts`).
import type { ComparisonRecord, RecordsReader } from "../records";
import { filesWaiting, judgeFilesOf, judgesRead } from "./comparison-state";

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

/** The comparisons of an experiment with a file that waits for its judge; of those `of` alone, when said. */
export const comparisonsToJudge = (
	records: RecordsReader,
	experiment: number,
	of?: readonly number[],
): ComparisonRecord[] =>
	newestOf(records, experiment, of).filter(
		(record) => waitingFiles(records, record).length,
	);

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
