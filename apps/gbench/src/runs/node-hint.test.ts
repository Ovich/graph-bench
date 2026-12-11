// The subgraph refusal's hint (exp-reading-3#1253): serve the subgraph as its own graph, then --node the rest.
import { expect, test } from "bun:test";
import { subgraphHint } from "./node-hint";

test("a node inside a subgraph: serve the parent, then --node the inner name", () => {
	expect(subgraphHint("draft_phase:write_summary")).toBe(
		"hint: serve the subgraph draft_phase as its own graph in langgraph.json, then run draft_phase --node write_summary",
	);
});

test("a nested id keeps everything after the first segment as the inner node", () => {
	expect(subgraphHint("a:b:c")).toBe(
		"hint: serve the subgraph a as its own graph in langgraph.json, then run a --node b:c",
	);
});
