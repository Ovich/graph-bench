// Where the page lands and `n` goes: the newest place, one rule (G-1, G-3, G-6).
import { expect, test } from "bun:test";
import type {
	ActivityRow,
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

type Listed = {
	graphId: string;
	name: string;
	startedAt: string;
	status?: string;
};

const stateWith = (
	servers: AgentServerState[],
	runs: Listed[],
	notAttached: GraphState[] = [],
): InstanceState =>
	({ servers, notAttached, runs }) as unknown as InstanceState;

const act = (seq: number, at: string, place: object): ActivityRow =>
	({
		seq,
		at,
		act: true,
		command: "gbench",
		text: "",
		...place,
	}) as ActivityRow;

// the client's turn (G-1, G-3, G-6): a seeded run at 03:14, app runs since, one running, an older stale "running" one
const turn: Listed[] = [
	{ graphId: "intake", name: "r30", startedAt: "2026-12-23T12:56:00.000Z" },
	{
		graphId: "application",
		name: "r399",
		startedAt: "2026-12-23T12:50:00.000Z",
		status: "running",
	},
	{
		graphId: "application",
		name: "r390",
		startedAt: "2026-12-23T12:45:00.000Z",
	},
	{
		graphId: "profile_reading",
		name: "r156",
		startedAt: "2026-12-23T11:20:00.000Z",
		status: "running",
	},
	{
		graphId: "intake",
		name: "seeded-it-en-v1-ai",
		startedAt: "2026-12-23T03:14:00.000Z",
	},
];

test("G-1/G-6: the newest place is the run started last across every graph, never an older running one, nor a served graph first", () => {
	const state = stateWith(
		[server("http://b", true, [graph("research", "up")])],
		[...turn].reverse(),
	);
	expect(landingPlaceOf(state, [])).toEqual({ graphId: "intake", run: "r30" });
});

test("G-1: the agent's last act (a seeded run's verb at 03:14) is older than the newest run: the run wins", () => {
	const seededAct = act(9, "2026-12-23T03:14:05.000Z", {
		graphId: "intake",
		run: "seeded-it-en-v1-ai",
	});
	expect(landingPlaceOf(stateWith([], turn), [seededAct])).toEqual({
		graphId: "intake",
		run: "r30",
	});
});

test("an act newer than every run (a lab's send) is where the page lands", () => {
	const labAct = act(12, "2026-12-23T13:00:00.000Z", { lab: "a" });
	expect(landingPlaceOf(stateWith([], turn), [labAct])).toEqual({ lab: "a" });
});

test("nothing recorded nor done: the first served graph (D13), else the waiting page", () => {
	expect(
		landingPlaceOf(
			stateWith([server("http://b", true, [graph("research", "up")])], []),
			[],
		),
	).toEqual({ graphId: "research" });
	expect(landingPlaceOf(null, [])).toBeUndefined();
	expect(landingPlaceOf(stateWith([], []), [])).toBeUndefined();
});

test("G-6: an act naming a run, however recent (a show of r156), never outranks the run started last; only a lab's does", () => {
	const showAct = act(14, "2026-12-23T13:05:00.000Z", {
		graphId: "profile_reading",
		run: "r156",
	});
	expect(landingPlaceOf(stateWith([], turn), [showAct])).toEqual({
		graphId: "intake",
		run: "r30",
	});
});
