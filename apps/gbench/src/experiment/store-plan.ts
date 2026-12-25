// What `start <file>` says of the store beside the cases (store-capture §6, §15): a whole graph must be served
// and named so, its replays need the store hook, runs recorded without it hold no seed; a step case on a graph that uses
// the store is not seeded. Each line said once, with its fix.
import type { ExperimentFile } from "@graph-bench/contracts";
import { Calls } from "../calls";
import { Capture } from "../capture";
import { closestName } from "../lib/verb-table";
import type { CaseRecord, Records } from "../records";
import { Versions } from "../versions";

/** The newest runs looked through for those recorded without the hook. */
const RUNS_LOOKED = 50;

/** A whole graph is replayed as its served graph: one langgraph.json doesn't serve is a fault. */
export function unservedText(
	folder: string,
	graph: string,
): string | undefined {
	const served = Versions.servedGraphIdsOf(folder);
	const near = nearGraphOf(graph, served);
	return served.includes(graph)
		? undefined
		: `${graph}: its name isn't a served graph id${near ? `: did you mean ${near}?` : ""}; ${served.length ? `langgraph.json serves ${served.join(", ")}` : "no langgraph.json serves a graph here"}`;
}

/** The served graph a name is near: a typo away, or the start of its id (`intake` for `intake_js`). */
export const nearGraphOf = (
	name: string,
	served: readonly string[],
): string | undefined =>
	closestName(name, [...served]) ??
	served.find((each) => each.startsWith(name));

/**
 * Replays read their seed through the store hook, loaded into every version server: where it can't load (Node before
 * 22.15, LangGraph bundled), they would read an empty store, and nothing is replayed (CLI decision 12).
 */
export function emptyStoreRefusal(
	cases: readonly CaseRecord[],
	folder: string,
): string | undefined {
	return cases.some((each) => each.seed?.namespaces.length)
		? Capture.storeHookRefusal(folder)
		: undefined;
}

/** What the store means for these cases, told: runs without the hook, unnamed graphs, a step case's unseeded store. */
export function storeLines(
	{ workOn }: ExperimentFile,
	records: Records,
): string[] {
	const { graph, step } = workOn;
	if (step)
		return records
			.poolOf(graph)
			.some((entry) => records.entries.storeOps(entry.entry).length)
			? [
					`${graph} uses the store: a step case's store is not seeded, its replays read an empty store`,
				]
			: [];
	const unhooked = records.runs
		.heads({ graphId: graph, limit: RUNS_LOOKED })
		.filter(
			(run) => run.status === "success" && !records.entries.ofRun(run.runId),
		);
	const capture = Capture.storeCaptureLine();
	return [
		...(capture === "store capture: on" ? [] : [capture]),
		...(unhooked.length
			? [
					`${unhooked.length} of the last runs of ${graph} recorded without the hook: their store is not seeded, none can fill a case (${unhooked
						.slice(0, 5)
						.map((run) => run.name)
						.join(", ")})`,
				]
			: []),
		...Calls.captured.unnamedGraphLines(records),
	];
}
