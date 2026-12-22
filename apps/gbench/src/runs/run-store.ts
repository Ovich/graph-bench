// A run's store as the hook kept it (store-capture §4, §5): the invocation the run is, the store it started on, and its
// store calls against it, as `show <run> --store` and the page's Store tool read it.
import type { StoreView } from "@graph-bench/contracts";
import { storeViewOf } from "../compare";
import type { EntryRecord, Records, RunRow } from "../records";

/** The run's entry and its store; none where it was recorded without the store hook. */
export function runStoreOf(
	records: Records,
	row: Pick<RunRow, "runId">,
): { entry: EntryRecord; view: StoreView } | undefined {
	const entry = records.entries.ofRun(row.runId);
	return (
		entry && {
			entry,
			view: storeViewOf(
				records.entries.seedOf(entry),
				records.entries
					.treeOf(entry)
					.flatMap((each) => records.entries.storeOps(each))
					.sort((one, other) => one.seq - other.seq),
				{ seedTakenAt: entry.startedAt },
			),
		}
	);
}
