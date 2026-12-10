import { expect, test } from "bun:test";
import type { AgentServerState } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { Sidebar } from "./app-shell";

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

const sidebarOf = (server: AgentServerState) =>
	renderToStaticMarkup(
		<Sidebar
			state={{ servers: [server], instance: {} } as never}
			experimentCount={0}
			onLabs={false}
			labsMarked={false}
			onExperiments={() => {}}
			marks={{}}
			onShow={() => {}}
		/>,
	);

test("the sidebar's server row says its capture state in doctor's words", () => {
	expect(sidebarOf(serverOf("active"))).toContain(">capture on<");
	expect(sidebarOf(serverOf("loaded"))).toContain(
		">capture on · no graph call yet<",
	);
	expect(sidebarOf(serverOf("bypass", "raw fetch"))).toContain(
		">capture bypass: raw fetch<",
	);
	expect(sidebarOf(serverOf("off"))).toContain(
		">capture off · ask your agent to turn it on<",
	);
});

test("a server whose state carries no capture says nothing of it", () => {
	expect(sidebarOf(serverOf(undefined))).not.toContain("server-capture");
});

test("the sidebar says each server's attach source and the instance's lab sends", () => {
	const html = renderToStaticMarkup(
		<Sidebar
			state={
				{
					servers: [
						{
							...serverOf("active"),
							attachedAt: new Date(2026, 11, 10, 9, 58).toISOString(),
							attachedBy: "probe",
						},
					],
					instance: {
						sends: {
							available: false,
							reason: "GBENCH_ANTHROPIC_API_KEY not set",
						},
					},
				} as never
			}
			experimentCount={0}
			onLabs={false}
			labsMarked={false}
			onExperiments={() => {}}
			marks={{}}
			onShow={() => {}}
		/>,
	);
	expect(html).toContain('data-component="attach-source"');
	expect(html).toContain("attached 09:58 by the start probe");
	expect(html).toContain('data-component="sends-status"');
	expect(html).toContain("lab sends off · GBENCH_ANTHROPIC_API_KEY not set");
});
