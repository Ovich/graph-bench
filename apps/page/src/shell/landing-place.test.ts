// A fresh page lands on a live graph, never one "not served now" (graph-bench-large-state#D13).
import { expect, test } from "bun:test";
import type {
	AgentServerState,
	GraphState,
	InstanceState,
} from "@graph-bench/contracts";
import { landingGraphOf, landingPlaceOf } from "./landing-place";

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

const stateWith = (
	servers: AgentServerState[],
	runs: { graphId: string; name: string }[],
	notAttached: GraphState[] = [],
): InstanceState =>
	({ servers, notAttached, runs }) as unknown as InstanceState;

test("L-a: an address that names nothing lands on the newest recorded run, even with a graph served", () => {
	const state = stateWith(
		[server("http://b", true, [graph("research", "up")])],
		[
			{ graphId: "profile_reading", name: "r7" },
			{ graphId: "research", name: "r2" },
		],
	);
	expect(landingPlaceOf(state, { isNewestRunAsked: true })).toEqual({
		graphId: "profile_reading",
		run: "r7",
	});
});

test("L-a: nothing served and runs recorded under a server that is down: the newest run, never the empty state", () => {
	const state = stateWith(
		[server("app:", false, [graph("profile_reading", "cant-reach")])],
		[{ graphId: "profile_reading", name: "seeded-3" }],
	);
	expect(landingPlaceOf(state)).toEqual({
		graphId: "profile_reading",
		run: "seeded-3",
	});
	expect(landingPlaceOf(state, { isNewestRunAsked: true })).toEqual({
		graphId: "profile_reading",
		run: "seeded-3",
	});
});

test("a fresh page lands on the first served graph (D13); with no run recorded, an address gone does too", () => {
	const state = stateWith(
		[server("http://b", true, [graph("research", "up")])],
		[{ graphId: "agent_js", name: "r1" }],
	);
	expect(landingPlaceOf(state)).toEqual({ graphId: "research" });
	expect(
		landingPlaceOf(stateWith(state.servers, []), { isNewestRunAsked: true }),
	).toEqual({ graphId: "research" });
});

test("nothing read, or nothing served nor recorded: no landing (the page waits)", () => {
	expect(landingPlaceOf(null)).toBeUndefined();
	expect(landingPlaceOf(stateWith([], []))).toBeUndefined();
});

test("L-4: the newest run asked (n with an act naming no run) is a live one first, else the newest recorded", () => {
	const state = {
		servers: [server("http://b", true, [graph("research", "up")])],
		notAttached: [],
		runs: [
			{ graphId: "profile_reading", name: "r9", status: "success" },
			{ graphId: "application", name: "r4", status: "running" },
		],
	} as unknown as InstanceState;
	expect(landingPlaceOf(state, { isNewestRunAsked: true })).toEqual({
		graphId: "application",
		run: "r4",
	});
});
