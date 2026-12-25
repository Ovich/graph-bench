// A layout never refused for a node ELK was not given (V4-24): an edge to a node outside the drawn tree is dropped.
import { expect, test } from "bun:test";
import { layoutOf } from "./graph-layout";

test("an edge to a node whose box is not drawn is left out, not refused by the layout", async () => {
	const layout = await layoutOf(
		{
			nodes: [
				{
					id: "plan",
					label: "plan",
					isSubgraph: false,
					isTerminal: false,
					fromRun: false,
				},
				// Drawn inside a box the picture does not hold, as a structure read at the other xray had it.
				{
					id: "research:think",
					label: "think",
					parent: "research",
					isSubgraph: false,
					isTerminal: false,
					fromRun: false,
				},
			],
			edges: [{ source: "plan", target: "research:think", conditional: false }],
			stale: [],
		},
		null,
	);
	expect(layout.nodes.map((node) => node.id)).toEqual(["plan"]);
	expect(layout.edges).toEqual([]);
});

test("a loop is drawn from the start down: the step it goes to stands under the one that sends it there", async () => {
	const nodeOf = (id: string) => ({
		id,
		label: id,
		isSubgraph: false,
		isTerminal: id.startsWith("__"),
		fromRun: false,
	});
	const edge = (source: string, target: string) => ({
		source,
		target,
		conditional: false,
	});
	const { nodes } = await layoutOf(
		{
			nodes: ["__start__", "tools", "agent", "__end__"].map(nodeOf),
			edges: [
				edge("tools", "agent"),
				edge("__start__", "agent"),
				edge("agent", "tools"),
				edge("agent", "__end__"),
			],
			stale: [],
		},
		null,
	);
	const top = (id: string) => nodes.find((node) => node.id === id)?.y ?? 0;
	expect(top("__start__")).toBeLessThan(top("agent"));
	expect(top("agent")).toBeLessThan(top("tools"));
	expect(top("agent")).toBeLessThan(top("__end__"));
});
