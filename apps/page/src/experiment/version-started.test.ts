// D40: the page left open inside an experiment goes to a version as it starts, once; while something is read it stays, and
// its top line offers the way.
import { expect, test } from "bun:test";
import type { OverviewExperiment } from "@graph-bench/contracts";
import { experiment, versionNamed } from "./experiment.fixture";
import { goesOver, startedSince, versionsThere } from "./version-started";

const withVersions = (...names: string[]): OverviewExperiment => ({
	...experiment,
	versions: ["original", ...names].map((name) => versionNamed(name)),
});
const three = withVersions("v1", "v2", "v3");
const four = withVersions("v1", "v2", "v3", "v4");
const onV3 = { shown: "v3", isReading: false };
const reading = { shown: "v3", isReading: true };

test("a version that starts is opened, from another version's panel, the original's, or the list with none open", () => {
	for (const shown of ["v3", "original", undefined])
		expect(
			startedSince(four, versionsThere(three), { shown, isReading: false })
				.opens,
		).toBe("v4");
	expect(
		startedSince(withVersions("v1"), versionsThere(withVersions()), {
			shown: undefined,
			isReading: false,
		}).opens,
	).toBe("v1");
});

test("while something is read it stays and offers the version; what was read closed, it moves nothing", () => {
	const first = startedSince(four, versionsThere(three), reading);
	expect(first.opens).toBeUndefined();
	expect(first.seen.offered).toBe("v4");
	const closed = startedSince(four, first.seen, onV3);
	expect(closed.opens).toBeUndefined();
	expect(closed.seen.offered).toBe("v4");
	// gone to, it is offered no more, nor back on v3
	const there = startedSince(four, closed.seen, { ...onV3, shown: "v4" });
	expect(there.seen.offered).toBeUndefined();
	expect(startedSince(four, there.seen, onV3).seen.offered).toBeUndefined();
});

test("once per version: back on v3 it stays, a further round of any moves nothing", () => {
	const { seen } = startedSince(four, versionsThere(three), onV3);
	const again: OverviewExperiment = {
		...four,
		versions: four.versions.map((each) => ({
			...each,
			progress: { doing: "replaying", done: 0, of: 9 },
		})),
	};
	for (const now of [four, again]) {
		const next = startedSince(now, seen, onV3);
		expect(next.opens).toBeUndefined();
		expect(next.seen).toBe(seen);
	}
});

test("a page opened after the version started is not moved to it", () => {
	const { opens, seen } = startedSince(four, versionsThere(four), onV3);
	expect([opens, seen.offered]).toEqual([undefined, undefined]);
});

test("two started between two reads: the last one; one refused before it began is offered no more", () => {
	const five = withVersions("v1", "v2", "v3", "v4", "v5");
	expect(startedSince(five, versionsThere(three), onV3).opens).toBe("v5");
	const { seen } = startedSince(four, versionsThere(three), reading);
	expect(startedSince(three, seen, onV3).seen.offered).toBeUndefined();
});

test("from one that ended with nothing tried the page goes over to the next; not from one with something to look at, nor while something is read, nor opened once it had ended", () => {
	const seen = { wasRunning: true, isReading: false };
	const ended = {
		...withVersions(),
		phase: "ended" as const,
		cases: 0,
	};
	expect(goesOver(ended, seen)).toBe(true);
	expect(goesOver({ ...ended, phase: "running" }, seen)).toBe(false);
	expect(goesOver({ ...ended, cases: 3 }, seen)).toBe(false);
	expect(goesOver({ ...three, phase: "ended", cases: 0 }, seen)).toBe(false);
	expect(goesOver(ended, { ...seen, isReading: true })).toBe(false);
	expect(goesOver(ended, { ...seen, wasRunning: false })).toBe(false);
});
