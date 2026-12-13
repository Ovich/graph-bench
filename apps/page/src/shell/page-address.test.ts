import { expect, test } from "bun:test";
import type { ExperimentSummary } from "@graph-bench/contracts";
import { addressFrom } from "./page-address";

const experiment = (id: string, labs: string[]): ExperimentSummary => ({
	id,
	question: "q",
	state: "running",
	spent: 0,
	budget: 1,
	opened: "2026-12-01T00:00:00Z",
	roundCount: 0,
	keptCount: 0,
	labs,
});
const experiments = [experiment("exp:2", ["w"]), experiment("exp:1", ["a"])];
const go = (typed: string, held = experiments) =>
	addressFrom(typed, "proj", ["agent"], held);

test("an experiment's address opens the experiment, as a run's opens the run (F7)", () => {
	const there = { goTo: { lab: "", experiment: "exp:1" } };
	expect(go("exp:1")).toEqual(there);
	expect(go("gbench://proj/exp:1")).toEqual(there);
	expect(go("proj/exp:1")).toEqual(there);
	expect(go("@exp")).toEqual({ goTo: { lab: "" } });
});

test("an experiment that is not there is said, and so is none at all", () => {
	expect(go("exp:9")).toEqual({
		problem: "no experiment exp:9; the project has: exp:2, exp:1",
	});
	expect(go("@exp", [])).toEqual({ problem: "no experiment yet" });
});

test("a variant of a lab sent in an experiment opens that experiment, else the lab", () => {
	expect(go("v:w-2")).toEqual({ goTo: { lab: "", experiment: "exp:2" } });
	expect(go("lab:a")).toEqual({ goTo: { lab: "", experiment: "exp:1" } });
	expect(go("v:z-1")).toEqual({ goTo: { lab: "z" } });
});

test("a graph's address reads as before", () => {
	expect(go("agent/run1")).toEqual({
		goTo: { graphId: "agent", run: "run1" },
	});
});
