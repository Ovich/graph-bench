// The left menu as drawn (runs-cases-waves#D21): the graphs that run on their own, those other graphs call, those not
// available now, folded; one quiet line for the servers; its width the person's.
import { expect, test } from "bun:test";
import type {
	AgentServerState,
	GraphState,
	InstanceState,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { widthByKey, widthIn } from "./menu-width";
import { Rail } from "./rail";

const graph = (
	name: string,
	runCount: number,
	more: Partial<GraphState> = {},
): GraphState => ({
	graph_id: name,
	assistant_id: name,
	name,
	state: "up",
	runCount,
	...more,
});
const server = (
	port: number,
	graphs: GraphState[],
	isUp = true,
): AgentServerState => ({
	url: `http://localhost:${port}`,
	language: "js",
	up: isUp,
	state: isUp ? "up" : "cant-reach",
	capture: "active",
	graphs: isUp
		? graphs
		: graphs.map((each) => ({ ...each, state: "cant-reach" as const })),
});
const app = (graphs: GraphState[]): AgentServerState => ({
	...server(0, graphs),
	url: "app:",
});

const menuOf = (state: Partial<InstanceState>, shownGraph?: string) =>
	renderToStaticMarkup(
		<Rail
			state={
				{
					notAttached: [],
					instance: {},
					project: { folder: "demo", name: "demo" },
					...state,
				} as InstanceState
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
			marks={{}}
			{...(shownGraph ? { shownGraph } : {})}
			onShow={() => {}}
			onGraphs={() => {}}
			beat={0}
		/>,
	);
/** The menu's list as read: headings, folds and graphs in their order, with their counts. */
const listOf = (html: string) =>
	[
		...html.matchAll(
			/<h3[^>]*>([^<]*)|<summary[^>]*>(.*?)<\/summary>|data-testid="sidebar-graph-([^"]*)".*?data-testid="graph-run-count">(\d+)/gs,
		),
	].map(([, heading, fold, name, count]) =>
		name ? `${name} ${count}` : (heading ?? fold),
	);
const titleOf = (html: string, name: string) =>
	new RegExp(`data-testid="sidebar-graph-${name}"[^>]*title="([^"]*)"`).exec(
		html,
	)?.[1];
const sourcesOf = (html: string) =>
	/data-testid="sources"[^>]*><i class="(.*?)"><\/i><span>(.*?)<\/span>/
		.exec(html)
		?.slice(1);

const shop = [
	app([
		graph("orders", 563),
		graph("offer", 452, { nestedRunCounts: { orders: 452 } }),
		graph("profile", 288, { nestedRunCounts: { orders: 280 } }),
		graph("skills", 35, { nestedRunCounts: { orders: 13 } }),
	]),
	server(2024, [graph("orders", 563), graph("settle", 208)], false),
];

test("the graphs that ran on their own, those other graphs called, then those not available now, folded; each once, most runs first", () => {
	const html = menuOf({
		servers: shop,
		notAttached: [graph("rows", 18, { state: "not-attached" })],
	});
	expect(listOf(html)).toEqual([
		"orders 563",
		"skills 35",
		"Subgraphs",
		"offer 452",
		"profile 288",
		"2 not available now",
		"settle 208",
		"rows 18",
	]);
	expect(html).toContain('<details class="rail-fold">');
	expect(titleOf(html, "orders")).toBe("orders: 563 runs");
	expect(titleOf(html, "offer")).toBe("offer: 452 runs\ncalled by orders");
	expect(titleOf(html, "profile")).toBe(
		"profile: 288 runs\n280 times called by orders, 8 on its own",
	);
	expect(titleOf(html, "skills")).toBe(
		"skills: 35 runs\n22 times on its own, 13 called by orders",
	);
});

test("a graph shown from the fold opens it; no subgraph known, one plain list; nothing available, all of it in sight", () => {
	expect(menuOf({ servers: shop }, "settle")).toContain(
		'<details class="rail-fold" open="">',
	);
	const own = [graph("agent", 0), graph("review", 2)];
	expect(listOf(menuOf({ servers: [server(2024, own)] }))).toEqual([
		"review 2",
		"agent 0",
	]);
	expect(listOf(menuOf({ servers: [server(2024, own, false)] }))).toEqual([
		"review 2",
		"agent 0",
	]);
});

test("the servers in one quiet line: what is stopped is said once, all their words on hover; the only one says its own whole", () => {
	const html = menuOf({ servers: shop });
	expect(sourcesOf(html)).toEqual(["dot", "the app · 1 server stopped"]);
	expect(html).toMatch(/title="the app: running\nlocalhost:2024: stopped · js/);
	expect(
		sourcesOf(menuOf({ servers: [server(1, []), server(2, [])] })),
	).toEqual(["dot", "2 servers up"]);
	expect(sourcesOf(menuOf({ servers: [server(2024, [])] }))).toEqual([
		"dot",
		"localhost:2024",
	]);
	const url = "http://localhost:2024";
	const state = `can't reach ${url}: stopped, or moved`;
	expect(
		sourcesOf(
			menuOf({
				servers: [server(2024, [], false)],
				status: {
					recording: "recording: off",
					storeCapture: "store capture: off",
					servers: { [url]: { state } },
				},
			}),
		),
	).toEqual(["dot off", state.replace("'", "&#x27;")]);
});

test("a server whose recorder is an older build's has to be restarted: one plain line says so, the command on hover", () => {
	const url = "http://localhost:2024";
	const html = menuOf({
		servers: [app([]), server(2024, [])],
		status: {
			recording: "recording: off",
			storeCapture: "store capture: off",
			servers: {
				[url]: {
					state: "up",
					capture:
						"capture active; a hook from an older build: restart the server: gbench record -- dev",
				},
			},
		},
	});
	expect(sourcesOf(html)).toEqual([
		"dot some-down",
		"the app · 1 server to restart",
	]);
	expect(html).toContain("restart the server: gbench record -- dev");
});

test("no hook errors, no 'no hooked app running', no store words: the app that doesn't run is said so", () => {
	const html = menuOf({
		servers: [app([graph("orders", 3)])],
		recording: {
			on: true,
			since: new Date().toISOString(),
			hookErrorsEarlier: { count: 910, last: "Error: x", before: "0.2.3" },
		},
		status: {
			recording:
				"recording on for demo (rec 23, since 22:08) (no hooked app running)",
			storeCapture: "store capture: on",
			servers: {},
		},
	});
	expect(sourcesOf(html)).toEqual(["dot off", "the app is not running"]);
	const read = html.replace(/title="[^"]*"/g, "");
	for (const word of ["hook", "rec 23", "store", "910"])
		expect(read).not.toContain(word);
	expect(html).toContain(
		"910 errors came from an earlier version of the recorder, none since.",
	);
});

test("the menu's width: from 208 to 420 px, 16 px a press of an arrow", () => {
	expect([100, 300.4, 900].map(widthIn)).toEqual([208, 300, 420]);
	expect(widthByKey(208, "ArrowRight")).toBe(224);
	expect(widthByKey(208, "ArrowLeft")).toBe(208);
	expect(widthByKey(208, "a")).toBeUndefined();
});
