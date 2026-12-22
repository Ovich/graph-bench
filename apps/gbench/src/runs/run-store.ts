// A run's store as the hook kept it (store-capture §4, §5): the invocation the run is, the store it started on, and its
// store calls against it, as `show <run> --store` and the page's Store tool read it.
import { pythonStoreGapOf, type StoreView } from "@graph-bench/contracts";
import { storeViewOf } from "../compare";
import { Project } from "../project";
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

/** V4-1: why a graph's runs keep no store calls when the project serves it from a Python file (T124), in the one wording
 * of show --store, the page's Store tool, record and doctor; undefined for a Node graph. */
export function storeGapOf(
	folder: string,
	graphId: string,
): string | undefined {
	const language = Project.find(folder, { served: [graphId] })?.graphs.find(
		(graph) => graph.id === graphId,
	)?.language;
	return language === "python" ? pythonStoreGapOf([graphId]) : undefined;
}
