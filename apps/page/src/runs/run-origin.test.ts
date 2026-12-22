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

test("T127 round 2: the picker's by column grows with a nested run's origin, two lines at most, never a fixed 80 px of four", async () => {
	const sheet = await Bun.file(
		new URL("../recording/recording.css", import.meta.url),
	).text();
	const tracks = /\.recruns\.here \.rrr \{[^}]*grid-template-columns:([^;]*);/
		.exec(sheet)?.[1]
		?.replace(/\s+/g, " ")
		.trim()
		.match(/minmax\([^)]*\)|\S+/g);
	// run, started, by: the third after the check mark's
	expect(tracks?.[3]).toMatch(/^minmax\(80px, \d(\.\d+)?fr\)$/);
});
