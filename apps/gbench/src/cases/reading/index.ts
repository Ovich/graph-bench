// What is read of a case: the run it came from, its place in its thread, the few words a person knows it by.
import type { CaseRecord, RecordsReader } from "../../records/reader";
import { inputOf, threadsOf } from "./threads";

export {
	callsOfTask,
	casesOfRun,
	enclosingOf,
	NESTED_TASKS_NOT_KEPT,
	parentTaskOf,
} from "./case-extraction";
export {
	type CasePlace,
	casePlaceOf,
	casesRecorded,
} from "./case-places";
export { firstMessageOf, inFewWords, inputInShort } from "./first-words";

export const CasesReading = {
	/** A whole graph's case: its seed kept, replayed as its input on a new thread, the state of the runs before it written there first (store-capture §3). */
	isWholeGraph: (found: Pick<CaseRecord, "seed">): boolean =>
		found.seed !== undefined,
	inputOf,
	threadsOf,
	/** How many cases, and how many a verdict counts them as. */
	countedOf: (cases: readonly CaseRecord[]) => ({
		count: cases.length,
		threads: new Set(threadsOf(cases).values()).size,
	}),
	/** The cases of these names in an experiment, those with a run. */
	named: (
		records: RecordsReader,
		experiment: number,
		names: readonly string[],
	): CaseRecord[] =>
		names.flatMap((name) => records.cases.get(experiment, name) ?? []),
};
