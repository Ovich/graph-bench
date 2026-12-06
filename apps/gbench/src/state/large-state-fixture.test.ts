// The large-state fixture (graph-bench-large-state#D9) reads as a thread of five runs, ≈60 channels, a subgraph of
// seven namespaces at one step.
import { expect, test } from "bun:test";
import { capturedSource, largeStateRuns } from "./state-fixtures.test-support";

test("the large-state fixture is five runs on one thread, 60 channels, 26 requirements with ids and one without", () => {
	const runs = largeStateRuns();
	const source = capturedSource(runs);
	const last = { graphId: "application", name: "r5" };
	expect(
		source.runsOfThread({
			graphId: "application",
			threadId: runs[0]?.threadId ?? "",
		}),
	).toHaveLength(5);
	const values = source.checkpoints(last).at(-1)?.values ?? {};
	expect(Object.keys(values)).toHaveLength(60);
	const requirements = values.requirements as { id?: string }[];
	expect(requirements.filter((item) => item.id)).toHaveLength(26);
	expect(requirements.filter((item) => !item.id)).toHaveLength(1);
	const namespaces = new Set(
		source
			.checkpoints({ graphId: "application", name: "r3" })
			.map((checkpoint) => checkpoint.namespace)
			.filter(Boolean),
	);
	expect(namespaces.size).toBe(7);
});
