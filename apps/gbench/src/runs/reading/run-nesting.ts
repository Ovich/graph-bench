// T127 (V2-6): a served graph's run nested in another's node, read as the CLI's show reads it (run-show's startedLine,
// T16): the run it is nested in, and the outermost run's origin, which it takes. The page says one origin from it.
// L-6, L-13: the two lead to each other: the parent's call made in the nested run, and each nested run's parent.
import type { NestedIn, RunParent } from "@graph-bench/contracts";
import { CallReading } from "../../calls/reading";
import type { RecordsReader, RunFacts } from "../../records/reader";

/** The run whose node invoked this one; undefined for a run nested in none. P-2: read per listed run, ids and facts only. */
export const outerRunOf = (
	records: RecordsReader,
	runId: string,
): RunFacts | undefined => {
	const outer = records.entries.outerRunIdOf(runId);
	return outer === undefined ? undefined : records.runs.factsOfRunId(outer);
};

/** Where the run is nested and who started its outermost run; undefined for a run nested in none. */
export function nestedInOf(
	records: RecordsReader,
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

/** L-13: the run a nested run sits in, as a list's row names it; undefined for a run nested in none. */
export function runParentOf(
	records: RecordsReader,
	runId: string,
): RunParent | undefined {
	const outer = outerRunOf(records, runId);
	return outer && { graph: outer.graphId, run: outer.name };
}

/**
 * L-6: the outer run's first call made in this run or in a run nested in it, `<graph>/<run>/<0001>`, read from the outer
 * run's calls as its Calls list numbers them; undefined for a run nested in none or with no call there.
 */
export function parentCallOf(
	records: RecordsReader,
	runId: string,
): string | undefined {
	const outer = outerRunOf(records, runId);
	const entry = records.entries.ofRun(runId);
	if (!outer || !entry) return undefined;
	const inside = new Set(
		records.entries.treeOf(entry).flatMap((each) => {
			const runId = records.entries.get(each)?.runId;
			const run = runId ? records.runs.ofRunId(runId) : undefined;
			return run ? [`${run.graphId}/${run.name}`] : [];
		}),
	);
	return CallReading.rows({ records }, outer).find(
		(row) => row.nestedRun && inside.has(row.nestedRun),
	)?.address;
}
