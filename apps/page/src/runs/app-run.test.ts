// L-9: an app's own run (app-project#1261, T83): who started it says so.
import { expect, test } from "bun:test";
import { isAppStartedRun } from "./app-run";

test("L-9: a run the app or seeded started is an app run; one graph-bench or a client started is not", () => {
	expect(isAppStartedRun({ startedBy: "app" })).toBe(true);
	expect(isAppStartedRun({ startedBy: "seeded" })).toBe(true);
	expect(isAppStartedRun({ startedBy: "graph-bench" })).toBe(false);
	expect(isAppStartedRun({ startedBy: "langgraph-sdk" })).toBe(false);
});
