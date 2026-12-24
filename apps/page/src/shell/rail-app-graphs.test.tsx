// L-7: the graphs the app captured runs of, while no server serves them, are available in the menu, as those a server
// serves.
import { expect, test } from "bun:test";
import {
	type AgentServerState,
	APP_RUNS_URL,
	type GraphState,
} from "@graph-bench/contracts";
import { localTimeOf } from "../lib/local-time";
import { graphFactsOf, graphMenuOf } from "./graphs-once";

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
const listedOf = (...menu: Parameters<typeof graphMenuOf>) =>
	Object.values(graphMenuOf(...menu)).map((graphs) =>
		graphs.map((one: GraphState) => one.graph_id),
	);

test("L-7: a down server's graphs the app ran, and those no server gives that it ran, are available; the others are not", () => {
	expect(
		listedOf(
			[
				server("http://localhost:2024", false, [
					graph("application", 3),
					graph("cv_phase"),
				]),
				server("http://localhost:2034", true, [graph("settle", 2)]),
			],
			[graph("intake", 2), { ...graph("review"), state: "not-attached" }],
		),
	).toEqual([["application", "settle", "intake"], [], ["cv_phase", "review"]]);
});

test("a graph the app and a server give is listed once; one its server no longer lists is not available", () => {
	const app = server(APP_RUNS_URL, true, [
		{ ...graph("strategy", 1), state: "up" },
	]);
	const up = server("http://localhost:2024", true, [
		{ ...graph("strategy"), state: "up" },
		{ ...graph("old"), state: "gone" },
	]);
	expect(listedOf([app, up], [])).toEqual([["strategy"], [], ["old"]]);
});

test("several callers are each named; an app-captured graph says when the app's last capture of it was (L-7)", () => {
	expect(
		graphFactsOf({
			name: "strategy",
			runCount: 25,
			nestedRunCounts: { brief: 13, application: 12 },
		}),
	).toBe("strategy: 25 runs\n13 times called by brief, 12 by application");
	const at = "2026-12-23T10:42:52.000Z";
	expect(
		graphFactsOf({ name: "a", runCount: 1, appRunCount: 1, lastRunAt: at }),
	).toBe(`a: 1 run\nlast captured ${localTimeOf(at)}`);
});
