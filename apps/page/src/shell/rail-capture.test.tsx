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
			onWizardShown={false}
			onNewExperiment={() => {}}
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

test("the rail lists each version's server with its port, starting ones pulsing, and how many are up (node-replay T10)", () => {
	const html = railOf(serverOf("active"), {
		versions: [
			{ name: "original", original: true, port: 47411, state: "ready" },
			{
				name: "v2",
				original: false,
				port: 47412,
				state: "starting",
				since: "2026-12-18T10:00:00.000Z",
			},
			{ name: "v3", original: false, state: "stopped" },
		],
	});
	expect(html).toContain('data-testid="rail-versions"');
	expect(html).toContain(":47411");
	expect(html).toContain('class="dot starting"');
	expect(html).toContain('class="dot off"');
	expect(html).toContain("1 server up");
	expect(html).toContain('data-testid="new-experiment-entry"');
	expect(railOf(serverOf("active"))).not.toContain("rail-versions");
});
