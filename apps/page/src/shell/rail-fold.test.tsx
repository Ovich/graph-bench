import { expect, test } from "bun:test";
import type { AgentServerState } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { Rail } from "./rail";

const url = "http://localhost:2025";
const names = ["agent", "a2", "a3", "a4", "a5", "a6"];

/** The rail of one server with six graphs (past the fold's five), `agent` with `agentRuns` runs, the others none. */
const railWith = (agentRuns: number, shownGraph?: string) => {
	const server: AgentServerState = {
		url,
		language: "js",
		up: true,
		state: "up",
		graphs: names.map((name) => ({
			graph_id: name,
			assistant_id: name,
			name,
			state: "up",
			runCount: name === "agent" ? agentRuns : 0,
		})),
	};
	return renderToStaticMarkup(
		<Rail
			state={
				{
					servers: [server],
					notAttached: [],
					instance: {},
					project: { folder: "demo" },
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
			shownGraph={shownGraph}
			onShow={() => {}}
			onGraphs={() => {}}
			beat={0}
		/>,
	);
};
const isFolded = (html: string) =>
	/<details class="never">.*data-testid="sidebar-graph-agent"/.test(html);

test("regression-checklist #13: a graph whose runs are all purged, not shown, moves under the fold; shown, it stays in sight", () => {
	expect(isFolded(railWith(3))).toBe(false);
	expect(isFolded(railWith(0))).toBe(true);
	expect(isFolded(railWith(0, "agent"))).toBe(false);
});
