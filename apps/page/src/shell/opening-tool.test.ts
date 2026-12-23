// The tool a graph opens on (graph-bench-state#D11, L-b): an app run on Calls, a graph run by its thread and its server.
import { expect, test } from "bun:test";
import { openingToolOf } from "./opening-tool";

const graphRun = { isAppRun: false, runsOnThread: 1, isGraphUp: true };
const appRun = { isAppRun: true, runsOnThread: 1, isGraphUp: true };

test("L-b: an app run opens on Calls, whatever tool the page had", () => {
	for (const tool of ["graph", "state", "client", "cost"] as const)
		expect(openingToolOf({ ...appRun, tool, isToolKept: false })).toBe("calls");
});

test("L-b: an app run opened with a kept tool (the hash's, Back's) keeps it only when it shows the run's data", () => {
	expect(openingToolOf({ ...appRun, tool: "graph", isToolKept: true })).toBe(
		"calls",
	);
	expect(openingToolOf({ ...appRun, tool: "state", isToolKept: true })).toBe(
		"calls",
	);
	expect(openingToolOf({ ...appRun, tool: "cost", isToolKept: true })).toBe(
		"cost",
	);
	expect(openingToolOf({ ...appRun, tool: "store", isToolKept: true })).toBe(
		"store",
	);
});

test("a graph run keeps its default: State on a thread of several runs, Graph while served, Calls otherwise", () => {
	expect(openingToolOf({ ...graphRun, tool: "calls", isToolKept: false })).toBe(
		"graph",
	);
	expect(
		openingToolOf({
			...graphRun,
			runsOnThread: 2,
			tool: "graph",
			isToolKept: false,
		}),
	).toBe("state");
	expect(
		openingToolOf({
			...graphRun,
			isGraphUp: false,
			tool: "graph",
			isToolKept: false,
		}),
	).toBe("calls");
	expect(openingToolOf({ ...graphRun, tool: "cache", isToolKept: true })).toBe(
		"cache",
	);
});
