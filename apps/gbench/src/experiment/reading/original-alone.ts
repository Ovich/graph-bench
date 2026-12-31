// The original run alone, as a reading takes it: itself against itself, under the questions in force or those last asked,
// and whether anybody is to judge it (runs-cases-waves, rule 8). What is said of it is `original-lines.ts`'s.
import type {
	ComparisonRecord,
	ExperimentRecord,
	RecordsReader,
} from "../../records/reader";
import { originalIn } from "./experiment-state";
import { comparisonOf, judgedAnewIn } from "./standing-comparison";
import { wantedOf } from "./waves";

/** The original against itself, under the questions in force or those last asked. */
export function itselfOf(
	records: RecordsReader,
	experiment: ExperimentRecord,
): ComparisonRecord | undefined {
	const original = originalIn(records, experiment);
	return comparisonOf(records, experiment, original, original);
}

/** The one its page reads: what its judges are at again on a changed rubric as they answer, as a version's page does. */
export function itselfReadOf(
	records: RecordsReader,
	experiment: ExperimentRecord,
): ComparisonRecord | undefined {
	const original = originalIn(records, experiment);
	return (
		judgedAnewIn(records, experiment, original, original) ??
		itselfOf(records, experiment)
	);
}

/** Whether what a version is asked to run on is for judges too: there is a question, and, of the original, a case with two replays (runs-cases-waves#D26). */
export function isForJudges(
	records: RecordsReader,
	experiment: ExperimentRecord,
	version: string,
): boolean {
	const { setup } = experiment;
	if (!setup.rubric.criteria.length) return false;
	if (version !== originalIn(records, experiment)) return true;
	return [...wantedOf(setup, version).values()].some((replays) => replays > 1);
}
