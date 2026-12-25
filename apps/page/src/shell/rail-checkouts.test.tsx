// The left menu over several checkouts: the project's graphs once each, a line per checkout's server.
import { expect, test } from "bun:test";
import type { AgentServerState, GraphState } from "@graph-bench/contracts";
import { graphFactsOf, graphsOnce, serverOfGraph } from "./graphs-once";
import { railDrawn } from "./rail.fixture";

const graph = (
	graph_id: string,
	state: "up" | "cant-reach" | "gone" | "not-attached" = "up",
) => ({
	graph_id,
	assistant_id: graph_id,
	name: graph_id,
	state,
	runCount: 5,
});
const server = (
	port: number,
	name: string | undefined,
	graphs: ReturnType<typeof graph>[],
	more: Partial<AgentServerState> = {},
): AgentServerState => ({
	url: `http://localhost:${port}`,
	language: "js",
	up: true,
	state: "up",
	capture: "off",
	graphs,
	...(name ? { checkout: { name, folder: `C:\\wt\\${name}` } } : {}),
	...more,
});

const railOf = (servers: AgentServerState[], notAttached: GraphState[] = []) =>
	railDrawn({ servers, notAttached }, { marks: { agent: "interrupted" } });
const count = (html: string, text: string) => html.split(text).length - 1;

const several = [
	server(3001, "main", [graph("agent"), graph("review")]),
	server(3002, "fix-refunds", [graph("agent"), graph("draft")]),
	server(3003, "1a2b3c4", [graph("agent", "cant-reach")], {
		up: false,
		state: "cant-reach",
	}),
];

test("several checkouts: each graph once, its mark said once; a line for each server", () => {
	expect(graphsOnce(several).map(({ graph_id }) => graph_id)).toEqual([
		"agent",
		"review",
		"draft",
	]);
	const html = railOf(several);
	expect(count(html, "agent: waiting")).toBe(1);
	expect(count(html, 'data-testid="checkout-server"')).toBe(3);
	for (const [name, port] of [
		["main", ":3001"],
		["fix-refunds", ":3002"],
		["1a2b3c4", ":3003"],
	])
		expect(html).toMatch(
			new RegExp(
				`rail-v-name menu-name">${name}</span>.*?<code>${port}</code>`,
			),
		);
	// the one that does not answer: today's mark, its state in a word
	expect(html).toContain(
		'<i class="dot off"></i><span class="rail-v-name menu-name">1a2b3c4</span><span class="rail-v-state">stopped</span>',
	);
	// the folder is in the tooltip alone
	expect(html.replace(/title="[^"]*"/g, "")).not.toContain("C:\\wt");
});

test("a graph only some servers give says whose, one that all give says nothing", () => {
	const factsOf = (name: string) => graphFactsOf(graph(name), several);
	expect(factsOf("draft")).toBe("draft: 5 runs\nserved by fix-refunds");
	expect(factsOf("review")).toBe("review: 5 runs\nserved by main");
	expect(factsOf("agent")).toBe("agent: 5 runs");
});

test("a graph is up while one server has it up, and is read from that one", () => {
	const turned = several.toReversed();
	expect(graphsOnce(turned)[0]?.state).toBe("up");
	expect(serverOfGraph(turned, "agent")?.checkout?.name).toBe("fix-refunds");
});

test("an app that doesn't run has no light among the servers either", () => {
	const lightWith = (recording: string) =>
		/data-testid="checkout-server"[^>]*><i class="([^"]*)"/.exec(
			railDrawn({
				servers: ["main", "other"].map((name) => ({
					url: "app:",
					language: "js",
					up: true,
					checkout: { name, folder: name },
					graphs: [],
				})),
				status: { recording, storeCapture: "", servers: {} },
			}),
		)?.[1];
	expect(lightWith("runs of demo kept (no hooked app running)")).toBe(
		"dot off",
	);
	expect(lightWith("runs of demo kept")).toBe("dot");
});

test("recorded runs and no server attached: the foot says no server is; with no graph at all, the menu says so", () => {
	const alone = railOf([], [graph("agent", "not-attached")]);
	expect(alone).not.toContain("no graph attached yet");
	expect(alone).toContain("no server attached");
	expect(railOf([])).toContain("no graph attached yet");
});
