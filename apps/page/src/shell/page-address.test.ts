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
	expect(go("v:w-2")).toEqual({
		goTo: { lab: "", experiment: "exp:2" },
		check: { variant: "w-2" },
	});
	expect(go("proj/v:w-2")).toEqual(go("v:w-2"));
	expect(go("lab:a")).toEqual({ goTo: { lab: "", experiment: "exp:1" } });
	expect(
		addressFrom("v:z-1", "proj", ["agent"], experiments, {
			labsOutside: ["z"],
		}),
	).toEqual({ goTo: { lab: "z" }, check: { variant: "z-1" } });
});

test("a graph's address reads as before", () => {
	expect(go("agent/run1")).toEqual({
		goTo: { graphId: "agent", run: "run1" },
	});
});

test("a lab the project does not have is said, a lab outside experiments opens", () => {
	const held = { labsOutside: ["solo"] };
	expect(addressFrom("v:nope", "proj", ["agent"], experiments, held)).toEqual({
		problem: "no lab nope in this project",
	});
	expect(addressFrom("lab:solo", "proj", ["agent"], experiments, held)).toEqual(
		{
			goTo: { lab: "solo" },
		},
	);
	expect(addressFrom("v:w-2", "proj", ["agent"], experiments, held)).toEqual({
		goTo: { lab: "", experiment: "exp:2" },
		check: { variant: "w-2" },
	});
});

test("a run the shown graph does not have is said; its runs, and another graph's, open", () => {
	const held = {
		labsOutside: [],
		shownRuns: { graphId: "agent", names: ["run1", "run2"] },
	};
	const open = (typed: string) =>
		addressFrom(typed, "proj", ["agent", "other"], experiments, held);
	expect(open("agent/nope")).toEqual({ problem: "no run nope in agent" });
	expect(open("agent/run2")).toEqual({
		goTo: { graphId: "agent", run: "run2" },
	});
	expect(open("other/nope")).toEqual({
		goTo: { graphId: "other", run: "nope" },
	});
	expect(open("agent")).toEqual({ goTo: { graphId: "agent" } });
});

test("a comparison's address opens it, and its pair; whose it is the page reads from it", () => {
	expect(go("compare:4")).toEqual({
		goTo: { lab: "", comparison: { n: 4 } },
		check: { comparison: 4 },
	});
	expect(go("gbench://proj/compare:4/12")).toEqual({
		goTo: { lab: "", comparison: { n: 4, pair: 12 } },
		check: { comparison: 4 },
	});
});

test("a version's number is read in the experiment shown, and is a graph's name with none", () => {
	const shown = (typed: string) =>
		addressFrom(typed, "proj", ["agent"], experiments, undefined, "exp:2");
	expect(shown("v7")).toEqual({
		goTo: { lab: "", experiment: "exp:2" },
		check: { version: "v7" },
	});
	expect(shown("original")).toEqual({
		goTo: { lab: "", experiment: "exp:2" },
		check: { version: "original" },
	});
	expect(go("v7")).toEqual({
		problem: "no graph v7 attached; attached: agent",
	});
});
