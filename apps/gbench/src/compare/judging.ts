// The judges of an experiment's comparisons, as the machinery asks after them: their answers read in first, then what still
// waits (`reading/judging.ts`).
import { type ComparisonRecord, forExperiment, type Records } from "../records";
import { judgesRead } from "./judges-read";
import { lastJudgedFor } from "./reading/judge-turns";
import {
	comparisonsStanding,
	comparisonsToJudge as comparisonsWaiting,
	filesToJudge as filesWaiting,
	filesToJudgeByVersion as filesWaitingByVersion,
	waitingFiles as waitingFilesOf,
} from "./reading/judging";

/** A comparison's files not answered whole yet; `left`: the answers still to come. */
export function waitingFiles(records: Records, record: ComparisonRecord) {
	judgesRead(records, record);
	return waitingFilesOf(records, record);
}

type OfExperiment = [experiment: number, of?: readonly number[]];

/** What `reading` finds of an experiment's comparisons, what their judges wrote since read in. */
const readInBefore =
	<T>(reading: (records: Records, ...asked: OfExperiment) => T) =>
	(records: Records, ...asked: OfExperiment): T => {
		for (const record of comparisonsStanding(records, ...asked))
			judgesRead(records, record);
		return reading(records, ...asked);
	};

/** The comparisons of an experiment with a file that waits for its judge; of those `of` alone, when said. */
export const comparisonsToJudge = readInBefore(comparisonsWaiting);

/** Every file of an experiment that waits for its judge; of the comparisons `of` alone, when said. */
export const filesToJudge = readInBefore(filesWaiting);

/** D4-9: how many of an experiment's files wait for their judge, by the version each judges, most first. */
export const filesToJudgeByVersion = readInBefore(filesWaitingByVersion);

/** The comparisons of an open experiment its last line asked judges of, each by its number: the others stay unread. */
const comparisonsAsked = (
	records: Records,
	experiment: number,
): ComparisonRecord[] =>
	lastJudgedFor(records)
		?.flatMap((n) => records.comparisons.get(n) ?? [])
		.filter(({ setup }) => setup.experiment === experiment) ??
	comparisonsStanding(records, experiment);

/**
 * The answers of every open experiment read in: before a command answers from where they stand. Every command waits for it,
 * so a comparison answered whole already is not read again.
 */
export function readAnswersIn(records: Records): void {
	for (const experiment of records.experiments.open()) {
		const its = forExperiment(records, experiment);
		for (const record of comparisonsAsked(its, experiment.n))
			if (waitingFilesOf(its, record).length) judgesRead(its, record);
	}
}
