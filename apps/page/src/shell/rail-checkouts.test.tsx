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

/** The app run from two checkouts, and one server beside; `up`: where a hooked process runs. */
const appOf = (up: string[]) =>
	railOf([
		...["main", "fix-refunds"].map((name) =>
			server(0, name, [graph("agent")], {
				url: "app:",
				isAppRunning: up.includes(name),
			}),
		),
		server(47302, "fix-refunds", [graph("agent")]),
	]);
const footOf = (html: string) =>
	/data-testid="sources"[^>]*title="([^"]*)"[^>]*><i class="[^"]*"><\/i><span>(.*?)<\/span>/
		.exec(html)
		?.slice(1);

test("the app's light is on only in the checkout it runs in, and its tip says the same", () => {
	const lights = [
		...appOf(["fix-refunds"]).matchAll(
			/data-testid="checkout-server" title="([^"]*)"><i class="([^"]*)"/g,
		),
	].map(([, tip = "", light]) => [tip.split("\n")[1], light]);
	expect(lights.slice(0, 2)).toEqual([
		["the app in main: not running", "dot off"],
		["the app in fix-refunds: running", "dot"],
	]);
});

test("the foot counts servers as servers and says the app apart, by its checkout's name", () => {
	expect(footOf(appOf(["fix-refunds"]))?.[1]).toBe(
		"the app in fix-refunds · 1 server up",
	);
	expect(footOf(appOf(["main", "fix-refunds"]))?.[1]).toBe(
		"the app in main and fix-refunds · 1 server up",
	);
	expect(footOf(appOf([]))?.[1]).toBe("the app is not running · 1 server up");
});

test("recorded runs and no server attached: the foot says no server is; with no graph at all, the menu says so", () => {
	const alone = railOf([], [graph("agent", "not-attached")]);
	expect(alone).not.toContain("no graph attached yet");
	expect(alone).toContain("no server attached");
	expect(railOf([])).toContain("no graph attached yet");
});
