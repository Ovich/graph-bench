import type { NestedIn, RunSummary } from "@graph-bench/contracts";

/** Who started a run, in the words the summary strip and the picker both say: `app`, `seeded`, `graph-bench` (T83). */
export const startedWordOf = (
	run: Pick<RunSummary, "byBench" | "startedBy">,
) =>
	run.byBench && run.startedBy !== "seeded" ? "graph-bench" : run.startedBy;

/** Nobody known started it: the server did not say. */
export const isStarterKnown = (run: Pick<RunSummary, "startedBy">) =>
	run.startedBy !== "" && run.startedBy !== "unknown";

/** A nested run says its outermost run's origin and the run it is nested in, as the CLI's show does (T16, T127). */
export const runOriginOf = (
	run: Pick<RunSummary, "byBench" | "startedBy"> & { nestedIn?: NestedIn },
): string =>
	run.nestedIn
		? `${startedWordOf(run.nestedIn)}, nested in ${run.nestedIn.graphId}/${run.nestedIn.name}`
		: startedWordOf(run);
