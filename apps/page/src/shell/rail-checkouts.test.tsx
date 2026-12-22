// The left menu over several checkouts: the project's graphs once each, a line per checkout's server; one checkout, the
// servers with their graphs as ever.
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
	expect(html).not.toContain('data-testid="sidebar-server"');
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
	expect(html).toMatch(/title="served by fix-refunds"[^>]*>.*?draft/);
	expect(html).toMatch(/title="served by main"[^>]*>.*?review/);
	const all = /<button[^>]*sidebar-graph-agent[^>]*>/.exec(html)?.[0];
	expect(all).not.toContain("title=");
	expect(
		railOf([server(1, "a", [graph("old", "gone")]), server(2, "b", [])]),
	).toContain('title="served by no server now"');
});

test("a graph is up while one server has it up, and is read from that one", () => {
	const turned = several.toReversed();
	expect(graphsOnce(turned)[0]?.state).toBe("up");
	expect(serverOfGraph(turned, "agent")?.checkout?.name).toBe("fix-refunds");
	expect(railOf(turned)).not.toContain('class="g on dim"');
});

test("one checkout: the servers with their graphs, no section of their own", () => {
	const html = railOf([server(3001, undefined, [graph("agent")])]);
	expect(count(html, 'data-testid="sidebar-server"')).toBe(1);
	expect(html).toContain("localhost:3001");
	expect(html).toContain(">capture off<");
	expect(html).not.toContain("rail-checkouts");
	expect(html).not.toContain("served by");
});

test("graphs with recorded runs and no server attached are listed and marked; with none at all, the menu says so", () => {
	const alone = railOf([], "agent", [graph("agent", "not-attached")]);
	expect(alone).not.toContain("no graph attached yet");
	expect(alone).toContain(
		'<span class="dot off"></span><span class="srv-url">not attached</span>',
	);
	expect(alone).toMatch(/class="g on dim"[^>]*sidebar-graph-agent.*?5 runs/);
	// beside servers: under their own line, once
	const beside = railOf(
		[server(3001, undefined, [graph("review")])],
		"review",
		[graph("agent", "not-attached")],
	);
	expect(count(beside, ">not attached<")).toBe(1);
	expect(beside.indexOf("sidebar-graph-review")).toBeLessThan(
		beside.indexOf("sidebar-graph-agent"),
	);
	expect(railOf([])).toContain("no graph attached yet");
	expect(railOf([])).not.toContain("not attached<");
});

test("V2-2: a long graph id is cut in its middle, its distinguishing end in sight, its whole name in its title; a short one whole", () => {
	const long = "intake_01_customer_profile_reading_x";
	const html = railOf([server(2024, undefined, [graph(long), graph("agent")])]);
	expect(html).toContain(`title="${long}"`);
	expect(html).toContain(`<span class="gkeep">${long.slice(-8)}</span>`);
	expect(html).toContain('<span class="gname" title="agent">agent</span>');
});

test("V2-12: names alike but for a part keep that part whole, the shared start and end cut at a word's edge", () => {
	const names = ["01", "02", "12"].map((n) => `intake_${n}_t_router`);
	const html = railOf([
		server(
			2024,
			undefined,
			names.map((name) => graph(name)),
		),
	]);
	for (const n of ["01", "02", "12"])
		expect(html).toContain(
			`<span class="gname cut" title="intake_${n}_t_router"><span class="ghead">intake_</span><span class="gkeep">${n}</span><span class="gtail">_t_router</span></span>`,
		);
});

test("V2-10: before the bench's first answer the rail claims no budget, no graph and no server: it says it is reading", () => {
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
	expect(html).toContain('data-component="GraphsReading"');
	expect(html).toContain("Reading the bench…");
});
