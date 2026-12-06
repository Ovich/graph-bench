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
			state={{ servers: [server] } as never}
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
		">capture loaded, no model call yet<",
	);
	expect(sidebarOf(serverOf("bypass", "raw fetch"))).toContain(
		">capture bypass: raw fetch<",
	);
	expect(sidebarOf(serverOf("off"))).toContain(">capture off<");
});

test("a server whose state carries no capture says nothing of it", () => {
	expect(sidebarOf(serverOf(undefined))).not.toContain("server-capture");
});
