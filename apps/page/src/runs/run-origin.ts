import type { RunSummary } from "@graph-bench/contracts";

/** Who started a run, in the words the summary strip and the picker both say: `app`, `seeded`, `graph-bench` (T83). */
export const runOriginOf = (
	run: Pick<RunSummary, "byBench" | "startedBy">,
): string =>
	run.byBench && run.startedBy !== "seeded" ? "graph-bench" : run.startedBy;
