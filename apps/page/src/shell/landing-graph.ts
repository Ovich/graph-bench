// The graph a fresh page lands on (graph-bench-large-state#D13): the first live one by name, by the brief's rule
// (graph-bench-field-fixes#D1, field-fixes-2#D1): its server up and still listing it; never one "not served now".
import type { AgentServerState } from "@graph-bench/contracts";

/** The first served graph's id, or undefined while none is served (the page then waits for one). */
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
