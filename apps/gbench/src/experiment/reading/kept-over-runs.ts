// What is kept of runs, in whichever thread reads them, begun anew once a purge took some of them: a run gone leaves
// nothing of its words nor of its price behind.
import { memoryOf, type RecordsReader } from "../../records/reader";

export function keptOverRuns<Kept>(
	records: RecordsReader,
	what: string,
): Map<string, Kept> {
	const kept = memoryOf(records, what, () => ({
		forgotten: records.forgotten(),
		by: new Map<string, Kept>(),
	}));
	const forgotten = records.forgotten();
	if (kept.forgotten !== forgotten) {
		kept.forgotten = forgotten;
		kept.by.clear();
	}
	return kept.by;
}
