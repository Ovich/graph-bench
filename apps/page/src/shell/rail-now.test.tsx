// doc 1374 in the rail: the Now entry above Experiments, a graph pulsing while it records a run, else when it last ran.
import { expect, test } from "bun:test";
import type { RunListing } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { Rail } from "./rail";

const runOf = (
	graphId: string,
	status: RunListing["status"],
	startedMsAgo: number,
): RunListing => ({
	graphId,
	name: "r1",
	threadId: "t",
	status,
	startedAt: new Date(Date.now() - startedMsAgo).toISOString(),
	byBench: false,
	startedBy: "app",
	calls: 1,
});

const railWith = (runs: RunListing[], isNowShown = false) =>
	renderToStaticMarkup(
		<Rail
			state={
				{
					servers: [
						{
							url: "app",
							language: "js",
							up: true,
							state: "up",
							graphs: ["application", "intake"].map((graph_id) => ({
								graph_id,
								assistant_id: graph_id,
								name: graph_id,
								state: "up",
								runCount: 4,
							})),
						},
					],
					notAttached: [],
					instance: {},
					project: { folder: "demo" },
					recording: { on: true },
					runs,
				} as never
			}
			disconnected={false}
			theme="light"
			onToggleTheme={() => {}}
			folded={false}
			onFold={() => {}}
			onNowShown={isNowShown}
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

const rowOf = (html: string, graph: string) =>
	new RegExp(`<button[^>]*sidebar-graph-${graph}"[\\s\\S]*?</button>`).exec(
		html,
	)?.[0] ?? "";

test("Now stands above Experiments, pulsing while runs record, still otherwise", () => {
	const live = railWith([runOf("application", "running", 5_000)], true);
	expect(live.indexOf("now-entry")).toBeLessThan(
		live.indexOf("experiments-entry"),
	);
	expect(live).toMatch(/class="rail-x on"[^>]*data-testid="now-entry"/);
	expect(live).toContain("1 run recording now, across every graph");
	const still = railWith([runOf("intake", "success", 5_000)]);
	expect(still).toContain("Recording is on; no run right now");
	expect(still).toContain("rail-still");
});

test("a graph recording a run pulses; an idle one says when it last ran, its runs counted in its tooltip", () => {
	const html = railWith([
		runOf("application", "running", 5_000),
		runOf("intake", "success", 125_000),
	]);
	expect(rowOf(html, "application")).toContain('data-testid="pulse"');
	expect(rowOf(html, "application")).toContain(
		"application is recording a run now",
	);
	expect(rowOf(html, "intake")).toContain(">2 min ago<");
	expect(rowOf(html, "intake")).toContain("intake: last run 2 min ago\n4 runs");
});
