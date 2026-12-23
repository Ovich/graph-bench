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
			onNowShown={false}
			onNow={() => {}}
			onLabs={false}
			onExperiments={() => {}}
			onCallLabsShown={false}
			onCallLabs={() => {}}
			marks={{}}
			markCauses={{}}
			onShow={() => {}}
			onGraphs={() => {}}
			beat={0}
		/>,
	);

test("the rail's server row says its capture state in doctor's words, and says nothing while capture is on", () => {
	expect(railOf(serverOf("active"))).not.toContain("server-capture");
	expect(railOf(serverOf("loaded"))).toContain(
		">capture on · no graph call since it started<",
	);
	expect(railOf(serverOf("bypass", "raw fetch"))).toContain(
		">capture bypass: raw fetch<",
	);
	expect(railOf(serverOf("off"))).toContain(">capture off<");
});

test("a server whose state carries no capture says nothing of it", () => {
	expect(railOf(serverOf(undefined))).not.toContain("server-capture");
});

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

test("T126 V2-2: a server down says the CLI's state words, never restarting…", () => {
	const since = new Date().toISOString();
	const url = "http://localhost:2025";
	const down: AgentServerState = {
		...serverOf(undefined),
		url,
		up: false,
		state: "cant-reach",
		graphs: [{ graph_id: "intake", assistant_id: "a", name: "intake", since }],
	};
	const said = `can't reach ${url}: stopped, moved, or (JS) one graph failed to import; see its console`;
	const html = railOf(down, {
		status: {
			recording: "recording: off",
			storeCapture: "store capture: on",
			servers: {
				[url]: { state: said, notServed: `not served now: intake (${url})` },
			},
		},
	});
	expect(html).toContain("can&#x27;t reach");
	expect(html).toContain("not served now: intake");
	expect(html).not.toContain("restarting…");
});

test("T126 V2-3: a server's capture is the CLI's words, never the page's own off", () => {
	const url = "http://localhost:2025";
	const html = railOf(serverOf("off"), {
		status: {
			recording: "recording: off",
			storeCapture: "store capture: on",
			servers: {
				[url]: {
					state: "up",
					capture: "capture on · no graph call since it started · this build",
				},
			},
		},
	});
	expect(html).toContain(
		">capture on · no graph call since it started · this build<",
	);
	expect(html).not.toContain(">capture off<");
});

test("T126 V2-4: an app project's footer says the CLI's store capture and app project lines, no green 'calls captured'", () => {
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
			onNowShown={false}
			onNow={() => {}}
			onLabs={false}
			onExperiments={() => {}}
			onCallLabsShown={false}
			onCallLabs={() => {}}
			marks={{}}
			markCauses={{}}
			onShow={() => {}}
			onGraphs={() => {}}
			beat={0}
		/>,
	);
	expect(html).toContain("app project: no run yet");
	expect(html).toContain("store capture: off");
	expect(html).not.toContain("calls captured");
});

test("T126 V2-2: the app gone says the recording line's 'no hooked app running', never restarting…", () => {
	const app: AgentServerState = {
		...serverOf(undefined),
		url: "app:",
		up: false,
		state: "cant-reach",
		graphs: [
			{
				graph_id: "intake",
				assistant_id: "a",
				name: "intake",
				since: new Date().toISOString(),
			},
		],
	};
	const html = railOf(app, {
		status: {
			recording:
				"recording on for app (all its checkouts) (rec 2, since 13:05, by 'yes') (no hooked app running)",
			storeCapture: "store capture: on",
			servers: {},
		},
	});
	expect(html).toContain(">no hooked app running<");
	expect(html).not.toContain("restarting…");
});

test("T126 V2-17, IS-3: a graph whose server is down says its server's silence in the graphs tooltip, never 'not served' nor 'failed'; the server what it served when last seen, as the CLI says", () => {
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
			onNowShown={false}
			onNow={() => {}}
			onLabs={false}
			onExperiments={() => {}}
			onCallLabsShown={false}
			onCallLabs={() => {}}
			marks={{ intake: "down" }}
			markCauses={{}}
			onShow={() => {}}
			onGraphs={() => {}}
			beat={0}
		/>,
	);
	expect(html).toContain("intake: its server did not answer");
	expect(html).not.toContain("not served now");
	expect(html).not.toContain("intake: failed");
	expect(html).toMatch(
		/data-testid="server-last-seen"[^>]*>last seen serving 1 graph \(2026-12-22 22:35\)</,
	);
});

test("V2-3: the server row's tooltip says the CLI's capture words, the row's own", () => {
	const url = "http://localhost:2025";
	const html = railOf(serverOf("off"), {
		status: {
			recording: "recording: off",
			storeCapture: "store capture: on",
			servers: {
				[url]: {
					state: "up",
					capture: "capture on · no graph call since it started · this build",
				},
			},
		},
	});
	expect(html).toContain(
		'title="http://localhost:2025 · python · capture on · no graph call since it started · this build',
	);
	expect(html).not.toContain("· capture off");
});

// its tip on focus is the page's to show: components-gate.spec.ts (D1-3)
test("round 2: a server row's facts are reached by the keyboard, its words the pointer's too", () => {
	const html = railOf(serverOf("active"));
	expect(html).toMatch(
		/data-component="server-row"[^>]*title="http:\/\/localhost:2025 · python/,
	);
	expect(html).toMatch(/data-component="server-row"[^>]*tabindex="0"/);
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

test("V3-9: an active server on an older build's hook says the CLI's words and restart line under its row; plain active says none", () => {
	const url = "http://localhost:2025";
	const railSaying = (capture: string) =>
		railOf(serverOf("active"), {
			status: {
				recording: "recording: off",
				storeCapture: "store capture: off",
				servers: { [url]: { state: "up", capture } },
			},
		});
	const older =
		"capture active; a hook from an older build: restart the server: gbench record -- npx @langchain/langgraph-cli dev --port 2025";
	expect(railSaying(older)).toContain('data-testid="server-capture"');
	expect(railSaying(older)).toContain(`>${older}<`);
	expect(railSaying("capture active")).not.toContain("server-capture");
});

test("a server restarting on its own URL rings the waiting pulse, never a breathing dot (0.3.0, two motions only)", () => {
	const since = new Date(Date.now() - 5_000).toISOString();
	const html = railOf({
		...serverOf("active"),
		up: false,
		state: "reloading",
		graphs: [{ graph_id: "agent", name: "agent", since } as never],
	} as AgentServerState);
	expect(html).toContain("restarting…");
	expect(html).toContain('class="pulse waits"');
	expect(html).not.toContain("dot restarting");
});
