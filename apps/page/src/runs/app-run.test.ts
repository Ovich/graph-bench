// L-9: an app's own run (app-project#1261, T83) says one thing in Graph and State.
import { expect, test } from "bun:test";
import { APP_RUN_NOTE, isAppStartedRun } from "./app-run";

test("L-9: a run the app or seeded started is an app run; one graph-bench or a client started is not", () => {
	expect(isAppStartedRun({ startedBy: "app" })).toBe(true);
	expect(isAppStartedRun({ startedBy: "seeded" })).toBe(true);
	expect(isAppStartedRun({ startedBy: "graph-bench" })).toBe(false);
	expect(isAppStartedRun({ startedBy: "langgraph-sdk" })).toBe(false);
});

test("L-9: the one wording names where an app run's data is", () => {
	expect(APP_RUN_NOTE).toBe(
		"No graph drawing or state for an app run: its model calls are in Calls.",
	);
});
