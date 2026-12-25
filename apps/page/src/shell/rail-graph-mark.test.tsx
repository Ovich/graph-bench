import { expect, test } from "bun:test";
import type {
	ActivityMark,
	AgentServerState,
	InstanceState,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { GraphLine } from "./graphs-filter";
import { GraphSwitcher } from "./keyboard-places";
import { railDrawn } from "./rail.fixture";

const url = "http://localhost:2025";

const stateOf = (server: AgentServerState, notServed?: string) =>
	({
		servers: [server],
		notAttached: [],
		instance: {},
		project: { folder: "demo" },
		status: {
			recording: "recording: off",
			storeCapture: "store capture: on",
			servers: {
				[url]: { state: `${url} up`, ...(notServed && { notServed }) },
			},
		},
	}) as unknown as InstanceState;

/** The menu's Runs entry, which wears the strongest mark; then the graphs as the graphs filter lists them. */
const drawnWith = (
	server: AgentServerState,
	notServed?: string,
	marks: Record<string, ActivityMark> = {},
) => {
	const state = stateOf(server, notServed);
	return {
		menu: railDrawn(state, { marks }),
		lines: server.graphs.map((graph) =>
			renderToStaticMarkup(
				<GraphLine
					ran={{ graphId: graph.graph_id, runs: 2, nested: 0 }}
					state={state}
					marks={marks}
					isKept={false}
					onToggle={() => {}}
					onOnly={() => {}}
				/>,
			),
		),
	};
};
const runsEntryOf = (html: string) =>
	/<button[^>]*data-testid="runs-entry".*?<\/button>/s.exec(html)?.[0] ?? "";

test("V3-1: a graph whose server is up and whose last run failed says 'last run failed' in the graphs filter and on the Runs entry's hover, never 'down'", () => {
	const { menu, lines } = drawnWith({
		url,
		language: "python",
		up: true,
		state: "up",
		graphs: [
			{
				graph_id: "dev_steps_py",
				assistant_id: "a",
				name: "dev_steps_py",
				state: "up",
				runCount: 2,
				lastRunFailed: true,
			},
		],
	});
	expect(menu).toContain("dev_steps_py: last run failed");
	expect(lines[0]).toContain('class="gmark failed"');
	expect(lines[0]).toContain(">last run failed<");
	for (const html of [menu, ...lines]) expect(html).not.toContain("down");
});

test("V3-1: a graph its server answers without listing says 'not served now' beside its mark, in the graphs filter as on the Runs entry's hover", () => {
	const { menu, lines } = drawnWith(
		{
			url,
			language: "python",
			up: true,
			state: "up",
			graphs: [
				{
					graph_id: "dev_steps_py",
					assistant_id: "a",
					name: "dev_steps_py",
					runCount: 2,
					lastRunFailed: true,
				},
			],
		},
		`not served now: dev_steps_py (${url})`,
	);
	expect(menu).toContain("dev_steps_py: last run failed · not served now");
	expect(lines[0]).toContain(">last run failed · not served now<");
	for (const html of [menu, ...lines]) expect(html).not.toContain("down");
});

test("V3-1: the graph switcher (g) says a served graph's failed mark as the graphs filter does, never 'down'", () => {
	const html = renderToStaticMarkup(
		<GraphSwitcher
			graphs={[
				{
					graph_id: "dev_steps_py",
					assistant_id: "a",
					name: "dev_steps_py",
					state: "up",
					lastRunFailed: true,
				},
			]}
			ran={[]}
			marks={{}}
			notServed={new Set()}
			onGo={() => {}}
			onClose={() => {}}
		/>,
	);
	expect(html).toContain('title="last run failed"');
	expect(html).not.toContain('title="down"');
});

test("F17: a graph whose last finished run didn't fail wears no red dot, whatever its server does: its silence is the server's to say", () => {
	const { menu, lines } = drawnWith({
		url,
		language: "js",
		up: false,
		state: "cant-reach",
		graphs: [
			{
				graph_id: "agent_js",
				assistant_id: "a",
				name: "agent_js",
				state: "cant-reach",
				runCount: 3,
			},
		],
	});
	for (const html of [menu, ...lines]) {
		expect(html).not.toContain("gmark failed");
		expect(html).not.toContain("last run failed");
		expect(html).not.toMatch(/title="[^"]*\nagent_js: /);
	}
});

test("F17: over the red, a thread that waits for a person, then a run going now; the red comes back once neither is there, as after a cut", () => {
	const graphOf = (graph_id: string) => ({
		graph_id,
		assistant_id: "a",
		name: graph_id,
		state: "up" as const,
		runCount: 2,
		lastRunFailed: true as const,
	});
	const marked = (marks: Record<string, ActivityMark>) =>
		drawnWith(
			{
				url,
				language: "js",
				up: true,
				state: "up",
				graphs: ["asks", "goes", "failed"].map(graphOf),
			},
			undefined,
			marks,
		);
	const all = marked({ asks: "interrupted", goes: "running", failed: "new" });
	expect(all.lines[0]).toContain(">waiting<");
	expect(all.lines[1]).toContain(">running<");
	expect(all.lines[2]).toContain(">last run failed<");
	expect(runsEntryOf(all.menu)).toContain("rail-flag gmark interrupted");
	expect(runsEntryOf(marked({ goes: "running" }).menu)).toContain(
		"rail-flag gmark running",
	);
	const cut = marked({});
	expect(cut.lines[1]).toContain(">last run failed<");
	expect(runsEntryOf(cut.menu)).toContain("rail-flag gmark failed");
});
