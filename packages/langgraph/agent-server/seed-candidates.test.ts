// run-node#1247: the nodes a thread can be written "as" so that nothing runs after them, read from a drawing.
import { expect, test } from "bun:test";
import { type GraphDrawing, seedCandidatesOf } from ".";

const drawing = (
	nodes: string[],
	edges: Array<[string, string, boolean?]>,
): GraphDrawing => ({
	nodes: ["__start__", ...nodes, "__end__"].map((id) => ({ id })),
	edges: edges.map(([source, target, conditional]) => ({
		source,
		target,
		...(conditional ? { conditional } : {}),
	})),
});

test("a pipeline's sink is its only candidate", () => {
	expect(
		seedCandidatesOf(
			drawing(
				["plan", "write"],
				[
					["__start__", "plan"],
					["plan", "write"],
					["write", "__end__"],
				],
			),
		),
	).toEqual({ nodes: ["plan", "write"], candidates: ["write"] });
});

test("several sinks come first by name, then a router that can end", () => {
	expect(
		seedCandidatesOf(
			drawing(
				["route", "b_sink", "a_sink"],
				[
					["__start__", "route"],
					["route", "a_sink", true],
					["route", "b_sink", true],
					["route", "__end__", true],
					["a_sink", "__end__"],
				],
			),
		).candidates,
	).toEqual(["a_sink", "b_sink", "route"]);
});

test("a ReAct loop has no sink: its router that can end is the candidate", () => {
	expect(
		seedCandidatesOf(
			drawing(
				["callModel", "tools"],
				[
					["__start__", "callModel"],
					["callModel", "tools", true],
					["callModel", "__end__", true],
					["tools", "callModel"],
				],
			),
		).candidates,
	).toEqual(["callModel"]);
});

test("a graph that never reaches the end has no candidate", () => {
	expect(
		seedCandidatesOf(
			drawing(
				["a", "b"],
				[
					["__start__", "a"],
					["a", "b"],
					["b", "a"],
				],
			),
		).candidates,
	).toEqual([]);
});
