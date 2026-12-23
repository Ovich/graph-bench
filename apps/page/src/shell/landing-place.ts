// Where the page lands and where `n` goes, one rule for both, in one place so another (the "live-now" landing) can replace
// it whole: the newest place, the run started last across every graph (a running one by its start like any other), or
// the agent's last lab act (a send) when it is newer than that run. An act naming a run never outranks it: app runs
// write no Activity, so the newest act is not the newest run (G-1, G-6). With nothing recorded nor done, the first live graph by name
// (graph-bench-large-state#D13, field-fixes#D1): its server up and still listing it; never one "not served now".
import type {
	ActivityRow,
	AgentServerState,
	InstanceState,
} from "@graph-bench/contracts";
import { newestActOf, type PageAddress, placeOf } from "../attention";
/** The first served graph's id, or undefined while none is served. */
export function landingGraphOf(
	servers: AgentServerState[],
): string | undefined {
	return servers
		.filter((server) => server.up)
		.flatMap((server) => server.graphs)
		.filter((graph) => graph.state !== "gone")
		.map((graph) => graph.graph_id)
		.sort()[0];
}

/** The newest place; undefined while the state is unread or nothing is served, recorded nor done (the page waits). */
export function landingPlaceOf(
	state: InstanceState | null,
	rows: ActivityRow[],
): PageAddress | undefined {
	if (!state) return undefined;
	const newestRun = state.runs.reduce<(typeof state.runs)[number] | undefined>(
		(held, run) =>
			!held || Date.parse(run.startedAt) > Date.parse(held.startedAt)
				? run
				: held,
		undefined,
	);
	// a lab's act has no run to weigh: it wins when newer; an act naming a run or a graph is weighed by its run's start
	const act = newestActOf(rows.filter((row) => row.lab !== undefined));
	const labPlace = act && placeOf(act);
	if (
		labPlace &&
		(!newestRun || Date.parse(act.at) > Date.parse(newestRun.startedAt))
	)
		return labPlace;
	if (newestRun) return { graphId: newestRun.graphId, run: newestRun.name };
	const served = landingGraphOf(state.servers);
	const notAttached = state.notAttached[0]?.graph_id;
	const graphId = served ?? notAttached;
	return graphId ? { graphId } : undefined;
}
