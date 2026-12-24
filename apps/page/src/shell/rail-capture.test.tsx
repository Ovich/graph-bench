import { expect, test } from "bun:test";
import type { AgentServerState, InstanceState } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { Rail } from "./rail";

const serverOf = (
	capture: AgentServerState["capture"],
	captureReason?: string | null,
): AgentServerState => ({
	url: "http://localhost:2025",
	language: "python",
	up: true,
	capture,
	captureReason,
	graphs: [],
});

const railOf = (server: AgentServerState, more: Partial<InstanceState> = {}) =>
	renderToStaticMarkup(
		<Rail
			state={
				{
					servers: [server],
					notAttached: [],
					instance: {},
					project: { folder: "demo" },
					...more,
				} as never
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
			onShow={() => {}}
			onGraphs={() => {}}
			beat={0}
		/>,
	);

test("the server row's tooltip says its attach source", () => {
	const html = railOf({
		...serverOf("active"),
		attachedAt: new Date(2026, 11, 10, 9, 58).toISOString(),
		attachedBy: "probe",
	});
	expect(html).toContain("attached 09:58 by the start probe");
});

test("T121: the hub button links to this home's own index alone; with none (GBENCH_NO_HUB, not running) no button", () => {
	const server = serverOf("active");
	expect(railOf(server)).not.toContain("all-projects-link");
	expect(railOf(server)).not.toContain("4174");
	const linked = railOf(server, { hub: "http://localhost:47861/" });
	expect(linked).toContain('href="http://localhost:47861/"');
	expect(linked).toContain('data-component="all-projects-link"');
});

test("T126 V2-4: an app project's footer says the CLI's app project line, nothing of the store", () => {
	const html = renderToStaticMarkup(
		<Rail
			state={
				{
					servers: [],
					notAttached: [],
					instance: {},
					project: { folder: "demo" },
					langgraphConfig: null,
					status: {
						recording: "recording: off",
						storeCapture:
							"store capture: off (no server here loads the hook: gbench capture on, or gbench record <your app's command>)",
						servers: {},
						appProject:
							"app project: no run yet; capture its calls, or bring recorded requests in from a folder",
					},
				} as never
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
			onShow={() => {}}
			onGraphs={() => {}}
			beat={0}
		/>,
	);
	expect(html).toContain("app project: no run yet");
	expect(html).not.toContain("store capture");
});

test("T126 V2-17, IS-3: a graph whose server is down wears no mark of its silence (F17), never 'not served' nor 'failed'; the server says what it served when last seen, as the CLI says", () => {
	const url = "http://localhost:2025";
	const down: AgentServerState = {
		...serverOf(undefined),
		url,
		up: false,
		state: "cant-reach",
		graphs: [
			{
				graph_id: "intake",
				assistant_id: "a",
				name: "intake",
				state: "cant-reach",
			},
		],
	};
	const html = renderToStaticMarkup(
		<Rail
			state={
				{
					servers: [down],
					notAttached: [],
					instance: {},
					project: { folder: "demo" },
					status: {
						recording: "recording: off",
						storeCapture: "store capture: on",
						servers: {
							[url]: {
								state: `can't reach ${url}`,
								lastSeen: "last seen serving 1 graph (2026-12-22 22:35)",
							},
						},
					},
				} as never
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
			onShow={() => {}}
			onGraphs={() => {}}
			beat={0}
		/>,
	);
	expect(html).not.toContain("not served now");
	expect(html).not.toContain('data-testid="mark-intake"');
	expect(html).not.toContain("last run failed");
	expect(html).toMatch(
		/title="localhost:2025: stopped[^"]*last seen serving 1 graph \(2026-12-22 22:35\)/,
	);
});

test("round 2 e2e: the footer says the app project line only while no server of its own is shown", () => {
	const html = railOf(serverOf("active"), {
		langgraphConfig: null,
		status: {
			recording: "recording: off",
			storeCapture: "store capture: on",
			servers: {},
			appProject: "app project: no run yet; capture its calls",
		},
	});
	expect(html).not.toContain("app project: no run yet");
});
