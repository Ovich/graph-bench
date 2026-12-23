// L-7: the graphs the app captured runs of, while no server serves them, are the app's in the menu: their own group,
// above the servers down; a graph a server serves now stays under it.
import { expect, test } from "bun:test";
import {
	type AgentServerState,
	APP_RUNS_URL,
	type GraphState,
} from "@graph-bench/contracts";
import { localTimeOf } from "../lib/local-time";
import { menuGroupsOf, runCountWordsOf } from "./graphs-once";

const graph = (graph_id: string, appRunCount?: number): GraphState => ({
	graph_id,
	assistant_id: graph_id,
	name: graph_id,
	state: "cant-reach",
	runCount: 4,
	...(appRunCount ? { appRunCount } : {}),
});
const server = (
	url: string,
	up: boolean,
	graphs: GraphState[],
): AgentServerState => ({
	url,
	language: "python",
	up,
	state: up ? "up" : "cant-reach",
	graphs,
});
const namesOf = (groups: ReturnType<typeof menuGroupsOf>) => [
	...groups.servers.map((each) => [
		each.url,
		each.graphs.map((one) => one.graph_id),
	]),
	["not attached", groups.notAttached.map((one) => one.graph_id)],
];

test("L-7: a down server's graphs the app ran, and those no server gives that it ran, are under the app, first", () => {
	const groups = menuGroupsOf(
		[
			server("http://localhost:2024", false, [
				graph("application", 3),
				graph("cv_phase"),
			]),
			server("http://localhost:2034", true, [graph("settle", 2)]),
		],
		[graph("intake", 2), { ...graph("review"), state: "not-attached" }],
	);
	expect(namesOf(groups)).toEqual([
		[APP_RUNS_URL, ["application", "intake"]],
		["http://localhost:2034", ["settle"]],
		["http://localhost:2024", ["cv_phase"]],
		["not attached", ["review"]],
	]);
	// under the app, a graph keeps the state the bench gives it: the app's, never its server's
	expect(groups.servers[0]?.graphs.map((one) => one.state)).toEqual([
		"cant-reach",
		"cant-reach",
	]);
});

test("L-7: the app's own group takes them in, after its own graphs; nothing the app ran, nothing moves", () => {
	const app = server(APP_RUNS_URL, true, [
		{ ...graph("strategy", 1), state: "up" },
	]);
	const down = server("http://localhost:2024", false, [
		graph("application", 1),
	]);
	expect(namesOf(menuGroupsOf([app, down], []))).toEqual([
		[APP_RUNS_URL, ["strategy", "application"]],
		["http://localhost:2024", []],
		["not attached", []],
	]);
	const plain = server("http://localhost:2024", false, [graph("cv_phase")]);
	expect(menuGroupsOf([plain], []).servers).toEqual([plain]);
});

test("a graph's run count says how many of its runs are nested in another graph's run, by that graph", () => {
	expect(
		runCountWordsOf({ runCount: 47, nestedRunCounts: { application: 12 } }),
	).toBe("47 runs · 12 nested in application");
	expect(
		runCountWordsOf({
			runCount: 5,
			nestedRunCounts: { application: 2, section_review: 1 },
		}),
	).toBe("5 runs · 2 nested in application, 1 in section_review");
	expect(runCountWordsOf({ runCount: 1 })).toBe("1 run");
});

test("L-7: an app-captured graph's count says when the app's last capture of it was", () => {
	const at = "2026-12-23T10:42:52.000Z";
	expect(
		runCountWordsOf({ runCount: 47, appRunCount: 40, lastRunAt: at }),
	).toBe(`47 runs · last captured ${localTimeOf(at)}`);
	expect(runCountWordsOf({ runCount: 3, lastRunAt: at })).toBe("3 runs");
});
