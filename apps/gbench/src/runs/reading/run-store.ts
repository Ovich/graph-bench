// A run's store as the hook kept it (store-capture §4, §5): the invocation the run is, the store it started on, and its
// store calls against it, as `show <run> --store` and the page's Store tool read it.
import type { StoreLine, StoreView } from "@graph-bench/contracts";
import { storeViewOf } from "../../compare/reading";
import type { EntryRecord, RecordsReader, RunRow } from "../../records/reader";

/** The run's entry, its store and the line of each of its operations; none where it was recorded without the store hook. */
export function runStoreOf(
	records: RecordsReader,
	row: Pick<RunRow, "runId">,
): { entry: EntryRecord; view: StoreView; lines: StoreLine[] } | undefined {
	const entry = records.entries.ofRun(row.runId);
	if (!entry) return undefined;
	const lines = records.entries
		.treeOf(entry)
		.flatMap((each) => records.entries.storeOps(each))
		.sort((one, other) => one.seq - other.seq);
	const view = storeViewOf(records.entries.seedOf(entry), lines, {
		seedTakenAt: entry.startedAt,
	});
	return { entry, view, lines };
}
