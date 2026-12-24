import { expect, test } from "bun:test";
import type { ActivityMark, AgentServerState } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { GraphSwitcher } from "./keyboard-places";
import { Rail } from "./rail";

const url = "http://localhost:2025";

const railWith = (
	server: AgentServerState,
	notServed?: string,
	marks: Record<string, ActivityMark> = {},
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
							[url]: { state: `${url} up`, ...(notServed && { notServed }) },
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
			marks={marks}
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
				lastRunFailed: true,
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

test("V3-1: a graph its server answers without listing says 'not served now' beside its mark, on its row as in the graphs tooltip", () => {
	const html = railWith(
		{
			url,
			language: "python",
			up: true,
			state: "up",
			graphs: [
				{
					graph_id: "dev_steps_py",
					assistant_id: "a",
					name: "dev_steps_py",
					runCount: 2,
					lastRunFailed: true,
				},
			],
		},
		`not served now: dev_steps_py (${url})`,
	);
	expect(html).toContain("dev_steps_py: last run failed · not served now");
	expect(html).toMatch(
		/data-testid="mark-dev_steps_py" title="last run failed · not served now"/,
	);
	expect(html).not.toContain('title="down"');
});

test("V3-1: the graph switcher (g) says a served graph's failed mark as its row does, never 'down'", () => {
	const html = renderToStaticMarkup(
		<GraphSwitcher
			graphs={[
				{
					graph_id: "dev_steps_py",
					assistant_id: "a",
					name: "dev_steps_py",
					state: "up",
					lastRunFailed: true,
				},
			]}
			marks={{}}
			notServed={new Set()}
			onGo={() => {}}
			onClose={() => {}}
		/>,
	);
	expect(html).toContain('title="last run failed"');
	expect(html).not.toContain('title="down"');
});

test("F17: a graph whose last finished run didn't fail wears no red dot, whatever its server does: its silence is the server's to say", () => {
	const html = railWith({
		url,
		language: "js",
		up: false,
		state: "cant-reach",
		graphs: [
			{
				graph_id: "agent_js",
				assistant_id: "a",
				name: "agent_js",
				state: "cant-reach",
				runCount: 3,
			},
		],
	});
	expect(html).not.toContain('data-testid="mark-agent_js"');
	expect(html).not.toContain("gmark failed");
	expect(html).not.toContain("last run failed");
	expect(html).not.toMatch(/title="[^"]*\nagent_js: /);
});

test("F17: over the red, a thread that waits for a person, then a run going now; the red comes back once neither is there, as after a cut", () => {
	const graphOf = (graph_id: string) => ({
		graph_id,
		assistant_id: "a",
		name: graph_id,
		state: "up" as const,
		runCount: 2,
		lastRunFailed: true as const,
	});
	const railMarked = (marks: Record<string, ActivityMark>) =>
		railWith(
			{
				url,
				language: "js",
				up: true,
				state: "up",
				graphs: ["asks", "goes", "failed"].map(graphOf),
			},
			undefined,
			marks,
		);
	const html = railMarked({
		asks: "interrupted",
		goes: "running",
		failed: "new",
	});
	expect(html).toMatch(/data-testid="mark-asks" title="waiting"/);
	expect(html).toMatch(/data-testid="mark-goes" title="running"/);
	expect(html).toMatch(/data-testid="mark-failed" title="last run failed"/);
	expect(html).toContain("rail-flag gmark interrupted");
	expect(railMarked({ goes: "running" })).toContain("rail-flag gmark running");
	expect(railMarked({})).toMatch(
		/data-testid="mark-goes" title="last run failed"/,
	);
});
