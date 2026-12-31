// A graph's mark as its recorded runs give it (D4, D28): what a run leaves behind, and what a server that answers again
// finds, so no server's coming or going hides a thread that waits.
import type { ActivityMark } from "@graph-bench/contracts";
import type { RecordsReader } from "./reader";

const RUNS_SCAN_MAX = 10_000;
/** How many newest Activity rows are read for an attach's `new`. */
const ACTIVITY_LOOKBACK = 2_000;

/**
 * The graph's strongest mark once a run left it (R22, D4, D28): another thread interrupted,
 * another run running, else cleared.
 */
export function graphMarkNow(
	records: RecordsReader,
	leaving: { graphId: string; name: string; threadId?: string },
): ActivityMark | null {
	const others = records.runs
		.list({ graphId: leaving.graphId, limit: RUNS_SCAN_MAX })
		.filter((run) => run.name !== leaving.name)
		// A run on the same thread is this one's past: a resume ends that thread's interrupt (v4-F14).
		.filter(
			(run) =>
				leaving.threadId === undefined || run.threadId !== leaving.threadId,
		);
	if (others.some((run) => run.threadStatus === "interrupted"))
		return "interrupted";
	if (
		others.some((run) => run.status === "running" || run.status === "pending")
	)
		return "running";
	// D4, D28 (v4-F4): the attach's `new` comes back once a stronger mark ends; the page clears it when the graph is shown
	if (wasMarkedNew(records, leaving.graphId)) return "new";
	return null;
}

/** Whether an attach row marked the graph `new` (whether the human opened it since is the page's to say). */
function wasMarkedNew(records: RecordsReader, graphId: string): boolean {
	return records.activity
		.tail(ACTIVITY_LOOKBACK)
		.some((row) => row.graphId === graphId && row.mark === "new");
}
