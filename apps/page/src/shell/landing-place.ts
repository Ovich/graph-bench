// Where the page lands, in one place: a fresh page with runs arriving lands on Now (doc 1374, isLandingOnNowAt).
// A fresh page: the first live graph by name, by the brief's rule (graph-bench-large-state#D13, graph-bench-field-fixes#D1,
// field-fixes-2#D1): its server up and still listing it; never one "not served now". An address that names nothing
// (a link or a hash kept from records since gone, L-a) and `n` when the newest act names no run (L-4): the newest run,
// a live one else the newest recorded, as is a page with nothing served.
import type { AgentServerState, InstanceState } from "@graph-bench/contracts";
import type { GraphPlace } from "../attention";
import { isLandingOnNow } from "../runs";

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

/** The place the page lands on; undefined while the state is unread or nothing is served nor recorded (the page waits). */
export function landingPlaceOf(
	state: InstanceState | null,
	/** The newest run first: an address gone, or `n` with an act that names no run. */
	opened: { isNewestRunAsked?: boolean } = {},
): GraphPlace | undefined {
	if (!state) return undefined;
	const newest =
		state.runs.find(
			(run) => run.status === "running" || run.status === "pending",
		) ?? state.runs[0];
	const newestRun = newest && { graphId: newest.graphId, run: newest.name };
	const served = landingGraphOf(state.servers);
	const servedGraph = served ? { graphId: served } : undefined;
	if (opened.isNewestRunAsked) return newestRun ?? servedGraph;
	const notAttached = state.notAttached[0]?.graph_id;
	return (
		servedGraph ??
		newestRun ??
		(notAttached ? { graphId: notAttached } : undefined)
	);
}

/** doc 1374: a page opened at no address lands on Now while recording is on and a run started in the last 2 min; else as above. */
export const isLandingOnNowAt = (
	state: InstanceState,
	nowMs: number,
): boolean => isLandingOnNow(state.runs, state.recording.on, nowMs);
