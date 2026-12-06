// A fresh link lands on a live graph, never one "not served now" (graph-bench-large-state#D13).
import { expect, test } from "bun:test";
import type { AgentServerState, GraphState } from "@graph-bench/contracts";
import { landingGraphOf } from "./landing-graph";

const graph = (graph_id: string, state: GraphState["state"]): GraphState => ({
	graph_id,
	assistant_id: graph_id,
	name: graph_id,
	state,
});
const server = (
	url: string,
	up: boolean,
	graphs: GraphState[],
): AgentServerState => ({ url, up, graphs }) as unknown as AgentServerState;

test("the landing graph is the first served one, skipping a down server's and a gone one", () => {
	const servers = [
		server("http://a", false, [graph("agent_js", "cant-reach")]),
		server("http://b", true, [
			graph("b_gone", "gone"),
			graph("research", "up"),
		]),
	];
	expect(landingGraphOf(servers)).toBe("research");
});

test("no served graph: no landing graph", () => {
	expect(
		landingGraphOf([
			server("http://a", false, [graph("agent_js", "cant-reach")]),
		]),
	).toBeUndefined();
});
