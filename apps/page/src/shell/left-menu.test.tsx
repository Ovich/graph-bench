// The left menu: Runs first, the switch that records them under it, then Experiments and Call labs; one quiet line for the
// servers; its width the person's.
import { expect, test } from "bun:test";
import type {
	AgentServerState,
	GraphState,
	InstanceState,
} from "@graph-bench/contracts";
import { widthByKey, widthIn } from "./menu-width";
import { railDrawn } from "./rail.fixture";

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

const menuOf = railDrawn;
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

test("Runs is first, the recorder's errors under it while there are some, then Experiments and Call labs; no graph is a row of the menu", () => {
	const html = menuOf(
		{
			servers: shop,
			recording: {
				on: true,
				hookErrors: { count: 2, first: "a", last: "b" },
			},
		},
		{ onRunsShown: true },
	);
	const placed = [
		'data-testid="runs-entry"',
		'data-testid="hook-errors"',
		'data-testid="experiments-entry"',
		'data-testid="call-labs-entry"',
		'data-testid="sources-line"',
	].map((part) => html.indexOf(part));
	expect(placed).not.toContain(-1);
	expect(placed).toEqual(placed.toSorted((one, other) => one - other));
	expect(html).toMatch(/class="rail-x on"[^>]*data-testid="runs-entry"/);
	expect(html).not.toContain("sidebar-graph-");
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

test("no 'no hooked app running', no store words: the app that doesn't run is said so", () => {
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
	for (const word of ["hooked", "rec 23", "store capture"])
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
