import { expect, test } from "bun:test";
import type { AgentServerState, MarkCause } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { GraphSwitcher } from "./keyboard-places";
import { Rail } from "./rail";

const url = "http://localhost:2025";

const railWith = (
	server: AgentServerState,
	notServedGraphs?: string[],
	markCauses: Record<string, MarkCause> = {},
) =>
	renderToStaticMarkup(
		<Rail
			state={
				{
					servers: [server],
					notAttached: [],
					instance: {},
					project: { folder: "demo" },
					status: {
						recording: "recording: off",
						storeCapture: "store capture: on",
						servers: {
							[url]: {
								state: `${url} up`,
								...(notServedGraphs && {
									notServed: `not served now: ${notServedGraphs.join(", ")} (${url})`,
									notServedGraphs,
								}),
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
			marks={{ dev_steps_py: "down", agent_js: "down" }}
			markCauses={markCauses}
			onShow={() => {}}
			onGraphs={() => {}}
			beat={0}
		/>,
	);

test("V3-1: a graph whose server is up and whose last run failed says 'last run failed' on its row and in the graphs tooltip, never 'down'", () => {
	const html = railWith({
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
			},
		],
	});
	expect(html).toContain("dev_steps_py: last run failed");
	expect(html).toMatch(
		/data-testid="mark-dev_steps_py" title="last run failed"/,
	);
	expect(html).not.toContain('title="down"');
	expect(html).not.toContain("dev_steps_py: failed");
});

test("V3-1: a graph its server does not serve now says 'not served now' on its row as in the graphs tooltip", () => {
	const html = railWith(
		{
			url,
			language: "python",
			up: false,
			state: "cant-reach",
			graphs: [
				{
					graph_id: "dev_steps_py",
					assistant_id: "a",
					name: "dev_steps_py",
					state: "cant-reach",
					runCount: 2,
				},
			],
		},
		["dev_steps_py"],
	);
	expect(html).toContain("dev_steps_py: not served now");
	expect(html).toMatch(
		/data-testid="mark-dev_steps_py" title="not served now"/,
	);
	expect(html).not.toContain('title="down"');
});

test("V3-1: the graph switcher (g) says a served graph's down mark as its row does, never 'down'", () => {
	const html = renderToStaticMarkup(
		<GraphSwitcher
			graphs={[
				{
					graph_id: "dev_steps_py",
					assistant_id: "a",
					name: "dev_steps_py",
					state: "up",
				},
			]}
			marks={{ dev_steps_py: "down", agent_js: "down" }}
			markCauses={{}}
			notServed={new Set()}
			onGo={() => {}}
			onClose={() => {}}
		/>,
	);
	expect(html).toContain('title="last run failed"');
	expect(html).not.toContain('title="down"');
});

test("V5-3: a served graph with no run whose mark is down was marked by its server's silence: never 'last run failed'", () => {
	const html = railWith({
		url,
		language: "js",
		up: true,
		state: "up",
		graphs: [
			{
				graph_id: "agent_js",
				assistant_id: "a",
				name: "agent_js",
				state: "up",
				runCount: 0,
			},
		],
	});
	expect(html).not.toContain("last run failed");
	expect(html).toContain("agent_js: its server did not answer");
});

test("V3-13: a graph with runs whose down mark is its server's silence says so, on its row, in the graphs tooltip and the switcher, never 'last run failed', even while the state read last still says up", () => {
	const graph = {
		graph_id: "agent_js",
		assistant_id: "a",
		name: "agent_js",
		state: "up" as const,
		runCount: 3,
	};
	const html = railWith(
		{ url, language: "js", up: true, state: "up", graphs: [graph] },
		undefined,
		{ agent_js: "server-silent" },
	);
	expect(html).not.toContain("last run failed");
	expect(html).toContain("agent_js: its server did not answer");
	expect(html).toMatch(
		/data-testid="mark-agent_js" title="its server did not answer"/,
	);
	const switcher = renderToStaticMarkup(
		<GraphSwitcher
			graphs={[graph]}
			marks={{ agent_js: "down" }}
			markCauses={{ agent_js: "server-silent" }}
			notServed={new Set()}
			onGo={() => {}}
			onClose={() => {}}
		/>,
	);
	expect(switcher).toContain('title="its server did not answer"');
});
