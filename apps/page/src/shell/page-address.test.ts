import { expect, test } from "bun:test";
import { addressFrom } from "./page-address";

const go = (typed: string) => addressFrom(typed, "proj", ["agent"]);

test("the Experiments screen's address opens it, as a run's opens the run", () => {
	expect(go("experiments")).toEqual({ goTo: { lab: "" } });
	expect(go("gbench://proj/experiments")).toEqual({ goTo: { lab: "" } });
});

test("Agent feedback is typed as its address says it; a graph of that name is the graph", () => {
	expect(go("feedback")).toEqual({ goTo: { feedback: true } });
	expect(addressFrom("feedback", "proj", ["feedback"])).toEqual({
		goTo: { graphId: "feedback" },
	});
});

test("a lab's or a variant's address opens the Experiments screen at its lab", () => {
	expect(go("lab:solo")).toEqual({ goTo: { lab: "solo" } });
	expect(go("v:w-2")).toEqual({ goTo: { lab: "w" } });
	expect(go("proj/v:w-2")).toEqual(go("v:w-2"));
});

test("a graph's address reads as before", () => {
	expect(go("agent/run1")).toEqual({
		goTo: { graphId: "agent", run: "run1" },
	});
	expect(go("v7")).toEqual({
		problem: "no graph v7 attached; attached: agent",
	});
});

test("the Runs page is typed as its address says it; a graph of that name is the graph", () => {
	expect(go("runs")).toEqual({ goTo: { runs: true } });
	expect(go("gbench://proj/runs")).toEqual({ goTo: { runs: true } });
	expect(addressFrom("runs", "proj", ["runs"])).toEqual({
		goTo: { graphId: "runs" },
	});
});

test("T127 (V2-24): the CLI's form of a version's replay is said, never silently not opened", () => {
	expect(go("v1/r12")).toEqual({
		problem:
			"v1/r12 is the CLI's address of a version's replay: open its experiment (exp:<n>) and the version there",
	});
	expect(go("original/r3")).toEqual({
		problem:
			"original/r3 is the CLI's address of a version's replay: open its experiment (exp:<n>) and the version there",
	});
});

test("a graph whose id holds a / is found with its run and its call", () => {
	expect(addressFrom("shop/intake/r8/0003", "proj", ["shop/intake"])).toEqual({
		goTo: { graphId: "shop/intake", run: "r8", call: "0003" },
	});
});
