// T127 (V2-6): a served graph's run nested in another's node, read as the CLI's show reads it (run-show's startedLine,
// T16): the run it is nested in, and the outermost run's origin, which it takes. The page says one origin from it.
import type { NestedIn } from "@graph-bench/contracts";
import type { Records, RunRow } from "../records";

/** The run whose node invoked this one; undefined for a run nested in none. */
const outerRunOf = (records: Records, runId: string): RunRow | undefined => {
	const parent = records.entries.ofRun(runId)?.parentEntry;
	const outer = parent ? records.entries.get(parent) : undefined;
	return outer ? records.runs.ofRunId(outer.runId) : undefined;
};

/** Where the run is nested and who started its outermost run; undefined for a run nested in none. */
export function nestedInOf(
	records: Records,
	runId: string,
): NestedIn | undefined {
	const outer = outerRunOf(records, runId);
	if (!outer) return undefined;
	let root = outer;
	const seen = new Set([runId, outer.runId]);
	for (
		let above = outerRunOf(records, root.runId);
		above && !seen.has(above.runId);
		above = outerRunOf(records, root.runId)
	) {
		seen.add(above.runId);
		root = above;
	}
	return {
		graphId: outer.graphId,
		name: outer.name,
		startedBy: root.startedBy,
		byBench: root.byBench,
	};
}
