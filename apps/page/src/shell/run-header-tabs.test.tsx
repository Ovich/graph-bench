// L-8: the tool tabs are the same seven from first paint to the run read, Store's among them.
import { expect, test } from "bun:test";
import type { RunDetail } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { PAGE_TOOLS } from "./page-tools";
import { RunHeader } from "./run-header";

const tabsOf = (run?: RunDetail) =>
	[
		...renderToStaticMarkup(
			<RunHeader
				graphName="agent"
				run={run}
				runName="r1"
				failedCalls={[]}
				onOpenCall={() => {}}
				liveSeq={1}
				tool="graph"
				onTool={() => {}}
				onGraphs={() => {}}
				runPicker={null}
			/>,
		).matchAll(/data-testid="tool-tab-(\w+)"/g),
	].map((found) => found[1]);

test("the tabs at first paint, the run unread, are the tabs once it is read", () => {
	const loaded = {
		graphId: "agent",
		name: "r1",
		status: "success",
		startedAt: "2026-12-10T10:00:00.000Z",
		endedAt: "2026-12-10T10:00:03.000Z",
		threadId: "t-1",
		startedBy: "graph-bench",
		byBench: true,
		calls: 1,
		callsFrom: "stream",
		tasks: [],
	} as unknown as RunDetail;
	expect(tabsOf()).toEqual(PAGE_TOOLS.map((each) => each.tool));
	expect(tabsOf(loaded)).toEqual(tabsOf());
	expect(tabsOf()).toContain("store");
});
