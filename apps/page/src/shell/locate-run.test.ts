// An address with a run and no range opens that run's day (runs-page plan, section 4).
import { expect, test } from "bun:test";
import type { RunDetail } from "@graph-bench/contracts";
import { TODAY } from "../runs";
import type { RunsAsked } from "./history-place";
import { askedHolding, locateRun } from "./locate-run";

const RUNS: Record<string, Partial<RunDetail>> = {
	"/api/runs/intake/r8": { graphId: "intake", startedAt: "2026-12-22T09:00Z" },
	"/api/runs/profile/r3": {
		graphId: "profile",
		nestedIn: { graphId: "intake", name: "r8" } as RunDetail["nestedIn"],
	},
};
const read = async (path: string) => {
	const run = RUNS[path];
	return run ? { value: run as RunDetail } : { problem: "404 no such run" };
};

test("a nested run is found in the time of the run that holds it", async () => {
	expect(await locateRun({ graphId: "profile", run: "r3" }, read)).toEqual({
		holder: RUNS["/api/runs/intake/r8"] as RunDetail,
	});
});

test("a run no one has is said as gone; a bench that does not answer is not", async () => {
	expect(await locateRun({ graphId: "intake", run: "r9" }, read)).toEqual({
		isGone: true,
		problem: "no run r9 in intake",
	});
	expect(
		await locateRun({ graphId: "intake", run: "r8" }, async () => ({
			problem: "no answer from the bench",
		})),
	).toMatchObject({ isGone: false });
});

const now = new Date(2026, 11, 25, 15, 0);
const holder = (startedAt: Date) => ({
	graphId: "intake",
	threadId: "t1",
	startedAt: startedAt.toISOString(),
});
const asked = (over: Partial<RunsAsked> = {}): RunsAsked => ({
	range: TODAY,
	graphs: [],
	...over,
});

test("a run already asked for changes nothing; one of another day opens its day", () => {
	const today = holder(new Date(2026, 11, 25, 9, 0));
	const kept = asked({ graphs: ["profile"], thread: "t1" });
	expect(askedHolding(kept, "profile", today, now)).toBe(kept);
	expect(
		askedHolding(kept, "profile", holder(new Date(2026, 11, 22, 9, 0)), now),
	).toEqual({
		range: { from: "2026-12-22T00:00", to: "2026-12-23T00:00" },
		graphs: ["profile"],
		thread: "t1",
	});
});

test("a filter that leaves the run out goes, and no other", () => {
	const today = holder(new Date(2026, 11, 25, 9, 0));
	expect(
		askedHolding(
			asked({ graphs: ["other"], thread: "t1" }),
			"intake",
			today,
			now,
		),
	).toEqual({ range: TODAY, graphs: [], thread: "t1" });
	expect(
		askedHolding(
			asked({ graphs: ["intake"], thread: "t9" }),
			"intake",
			today,
			now,
		),
	).toEqual({ range: TODAY, graphs: ["intake"] });
});
