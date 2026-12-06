// `gbench purge` on the captured calls (capture-hook#D14, #D24): all of them, or one graph's.
import type { Records } from "../records";

/** The graph's captured calls: those of its assistants, and those of every run the bench holds for it. */
export function purgeCapturedOfGraph(
	records: Records,
	graph: { graphId: string; assistantIds: string[] },
): number {
	const runIds = records.runs
		.list({ graphId: graph.graphId, limit: Number.MAX_SAFE_INTEGER })
		.map((run) => run.runId);
	return records.captured.removeOf({
		assistantIds: graph.assistantIds,
		runIds,
	});
}

/** Every captured call of the folder. */
export function purgeCapturedAll(records: Records): number {
	return records.captured.removeAll();
}
