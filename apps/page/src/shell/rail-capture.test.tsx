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

test("the rail's server row says its capture state in doctor's words, and says nothing while capture is on", () => {
	expect(railOf(serverOf("active"))).not.toContain("server-capture");
	expect(railOf(serverOf("loaded"))).toContain(
		">capture on · no graph call yet<",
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

test("T121, T126 V2-2: the app gone is not served now, never restarting…; a graph server down a moment still restarts", () => {
	const since = new Date().toISOString();
	const down = (url: string): AgentServerState => ({
		...serverOf(undefined),
		url,
		up: false,
		state: "cant-reach",
		graphs: [{ graph_id: "intake", assistant_id: "a", name: "intake", since }],
	});
	const app = railOf(down("app:"));
	expect(app).toContain("not served now");
	expect(app).not.toContain("restarting…");
	expect(railOf(down("http://localhost:2025"))).toContain("restarting…");
});
