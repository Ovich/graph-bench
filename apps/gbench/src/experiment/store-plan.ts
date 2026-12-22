// What `start <file> --dry-run` says of the store beside the cases (store-capture §6, §15): a whole graph must be served
// and named so, its replays need the store hook, runs recorded without it hold no seed; a step case on a graph that uses
// the store is not seeded. Each line said once, with its fix.
import type { ExperimentFile } from "@graph-bench/contracts";
import type { CasesFound } from "../cases";
import { storeCaptureLine } from "../lib/store-capture-state";
import type { Records } from "../records";
import { Versions } from "../versions";

/** The newest runs looked through for those recorded without the hook. */
const RUNS_LOOKED = 50;

/** The lines that keep a first case of a graph, one the person's yes, one the agent's to fill. */
export const noCaseLines = (graph: string): string[] => [
	"ask: gbench record <your app's start command> --ok '<their words>'",
	`fill: gbench run ${graph} --input-file <input.json> --seed <file|run>, for a state the app hasn't reached`,
];

/** The graphs the project's langgraph.json serves; none where it can't be read. */
export function servedGraphsOf(folder: string): string[] {
	try {
		return Versions.hookSettingsOf(folder).servedGraphs;
	} catch {
		return [];
	}
}

/** A whole graph is replayed as its served graph: one langgraph.json doesn't serve is a fault. */
export function unservedText(
	folder: string,
	graph: string,
): string | undefined {
	const served = servedGraphsOf(folder);
	return served.includes(graph)
		? undefined
		: `no served graph ${graph}; ${served.length ? `langgraph.json serves ${served.join(", ")}` : "no langgraph.json serves a graph here"}`;
}

/**
 * Replays read their seed through the store hook, loaded into every version server: where it can't load, they would read
 * an empty store, and nothing is replayed (CLI decision 12). The bundled-LangGraph half is the version servers' (T7b).
 */
export function emptyStoreRefusal(found: CasesFound): string | undefined {
	if (!found.cases.some((each) => each.seed?.namespaces.length))
		return undefined;
	const line = storeCaptureLine();
	const why =
		/^store capture: off \((.+?)(; model calls are still captured)?\)$/.exec(
			line,
		)?.[1];
	return why ? `replays would read an empty store: ${why}` : undefined;
}

/** What the store means for these cases, told: runs without the hook, unnamed graphs, a step case's unseeded store. */
export function storeLines(
	{ workOn }: ExperimentFile,
	records: Records,
	folder: string,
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
	const served = servedGraphsOf(folder);
	const unnamed = served.length
		? records.runs.graphsRecorded().filter((each) => !served.includes(each))
		: [];
	const capture = storeCaptureLine();
	return [
		...(capture === "store capture: on" ? [] : [capture]),
		...(unhooked.length
			? [
					`${unhooked.length} of the last runs of ${graph} recorded without the hook: their store is not seeded, none is a case (${unhooked
						.slice(0, 5)
						.map((run) => run.name)
						.join(", ")})`,
				]
			: []),
		...unnamed.map(
			(each) =>
				`a run of graph "${each}" (no served graph has this name): name it, compile({ name: "${graph}" }), or invoke with { metadata: { graph_id: "${graph}" } }`,
		),
	];
}
