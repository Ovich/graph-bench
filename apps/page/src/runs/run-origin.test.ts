// T127 (V2-6): a nested run says one origin, its outermost run's, and where it is nested, as the CLI's show does; the
// picker's own row and its "other graphs" list say it alike.
import { expect, test } from "bun:test";
import { runOriginOf } from "./run-origin";

test("a run nested in another's node takes its outermost run's origin and names the run it is nested in", () => {
	expect(
		runOriginOf({
			byBench: false,
			startedBy: "app",
			nestedIn: {
				graphId: "intake_js",
				name: "r1",
				startedBy: "graph-bench",
				byBench: true,
			},
		}),
	).toBe("graph-bench, nested in intake_js/r1");
	expect(runOriginOf({ byBench: false, startedBy: "app" })).toBe("app");
	expect(runOriginOf({ byBench: true, startedBy: "seeded" })).toBe("seeded");
	expect(runOriginOf({ byBench: true, startedBy: "graph-bench" })).toBe(
		"graph-bench",
	);
});
