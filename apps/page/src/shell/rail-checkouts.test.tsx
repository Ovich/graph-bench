// The left menu over several checkouts: the project's graphs once each, a line per checkout's server.
import { expect, test } from "bun:test";
import type {
	AgentServerState,
	GraphState,
	InstanceState,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { graphsOnce, serverOfGraph } from "./graphs-once";
import { Rail } from "./rail";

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

const railOf = (
	servers: AgentServerState[],
	shownGraph = "agent",
	notAttached: GraphState[] = [],
) =>
	renderToStaticMarkup(
		<Rail
			state={
				{
					servers,
					notAttached,
					instance: {},
					project: { folder: "demo", name: "demo" },
				} as unknown as InstanceState
			}
			disconnected={false}
			theme="light"
			onToggleTheme={() => {}}
			folded={false}
			onFold={() => {}}
			onLabs={false}
			onExperiments={() => {}}
			onCallLabsShown={false}
			onCallLabs={() => {}}
			marks={{ agent: "interrupted" }}
			shownGraph={shownGraph}
			onShow={() => {}}
			onGraphs={() => {}}
			beat={0}
		/>,
	);
const count = (html: string, text: string) => html.split(text).length - 1;

const several = [
	server(3001, "main", [graph("agent"), graph("review")]),
	server(3002, "fix-refunds", [graph("agent"), graph("draft")]),
	server(3003, "1a2b3c4", [graph("agent", "cant-reach")], {
		up: false,
		state: "cant-reach",
	}),
];

test("several checkouts: each graph once, with one count, one highlight and one mark; a line for each server", () => {
	const html = railOf(several);
	for (const name of ["agent", "review", "draft"])
		expect(count(html, `data-testid="sidebar-graph-${name}"`)).toBe(1);
	expect(count(html, 'class="g on')).toBe(1);
	expect(count(html, 'data-testid="mark-agent"')).toBe(1);
	expect(count(html, 'data-testid="checkout-server"')).toBe(3);
	for (const [name, port] of [
		["main", ":3001"],
		["fix-refunds", ":3002"],
		["1a2b3c4", ":3003"],
	])
		expect(html).toMatch(
			new RegExp(`rail-v-name">${name}</span>.*?<code>${port}</code>`),
		);
	// the one that does not answer: today's mark, its state in a word
	expect(html).toContain(
		'<i class="dot off"></i><span class="rail-v-name">1a2b3c4</span><span class="rail-v-state">stopped</span>',
	);
	// the folder is in the tooltip alone
	expect(html.replace(/title="[^"]*"/g, "")).not.toContain("C:\\wt");
});

test("a graph only some servers give says whose, one that all give says nothing", () => {
	const html = railOf(several);
	expect(html).toMatch(
		/title="draft: 5 runs\nserved by fix-refunds"[^>]*>.*?draft/s,
	);
	expect(html).toMatch(
		/title="review: 5 runs\nserved by main"[^>]*>.*?review/s,
	);
	const all = /<button[^>]*sidebar-graph-agent[^>]*>/.exec(html)?.[0];
	expect(all).not.toContain("served by");
});

test("a graph is up while one server has it up, and is read from that one", () => {
	const turned = several.toReversed();
	expect(graphsOnce(turned)[0]?.state).toBe("up");
	expect(serverOfGraph(turned, "agent")?.checkout?.name).toBe("fix-refunds");
	expect(railOf(turned)).not.toContain('class="g on dim"');
});

test("T127 round 2 (V2-12): a graph's name is whole, never cut; a long one breaks only after an underscore, never mid-word", () => {
	const long = "profile_reading_js";
	const html = railOf([server(2024, undefined, [graph(long), graph("agent")])]);
	expect(html).toContain(
		`<span class="gname">profile_<wbr/>reading_<wbr/>js</span>`,
	);
	expect(html).toContain('<span class="gname">agent</span>');
	expect(html).not.toContain("gkeep");
});

test("V2-10: before the bench's first answer the rail claims no budget, no graph and no server, and shows nothing new while it reads", () => {
	const html = renderToStaticMarkup(
		<Rail
			state={null}
			disconnected={false}
			theme="light"
			onToggleTheme={() => {}}
			folded={false}
			onFold={() => {}}
			onLabs={false}
			onExperiments={() => {}}
			onCallLabsShown={false}
			onCallLabs={() => {}}
			marks={{}}
			onShow={() => {}}
			onGraphs={() => {}}
			beat={0}
		/>,
	);
	for (const claim of [
		"No budget",
		"no graph attached yet",
		"no server attached",
		"record",
	])
		expect(html).not.toContain(claim);
	// a menu still reading shows nothing new: no words, no placeholder bars; its rows appear as they come
	expect(html).not.toContain("GraphsReading");
	expect(html).not.toContain("Reading the bench");
});

test("recorded runs and no server attached: their graphs are listed, and the foot says no server is; with none at all, the menu says so", () => {
	const alone = railOf([], "agent", [graph("agent", "not-attached")]);
	expect(alone).not.toContain("no graph attached yet");
	expect(alone).toMatch(/class="g on dim"[^>]*sidebar-graph-agent/);
	expect(alone).toContain("no server attached");
	expect(railOf([])).toContain("no graph attached yet");
});
