// The large-state fixture (graph-bench-large-state#D9) reads as a thread of five runs on `large_state`, ≈60 channels
// with schema roles, model calls, and a subgraph of seven namespaces at one step.
import { expect, test } from "bun:test";
import { ChatUsage } from "@graph-bench/langgraph";
import { capturedSource, largeStateRuns } from "./state-fixtures.test-support";
import { StateView } from "./state-view";

const graphId = "large_state";

test("the large-state fixture is five runs on one `large_state` thread, 60 channels, 26 requirements with ids and one without", () => {
	const runs = largeStateRuns();
	const source = capturedSource(runs);
	expect(runs.every((run) => run.graph === graphId)).toBe(true);
	expect(
		source.runsOfThread({ graphId, threadId: runs[0]?.threadId ?? "" }),
	).toHaveLength(5);
	const values = source.checkpoints({ graphId, name: "r5" }).at(-1)?.values;
	expect(Object.keys(values ?? {})).toHaveLength(60);
	const requirements = (values?.requirements ?? []) as { id?: string }[];
	expect(requirements.filter((item) => item.id)).toHaveLength(26);
	expect(requirements.filter((item) => !item.id)).toHaveLength(1);
});

test("the schemas declare input, output and internal channels, and a retry count whose value is the wrong type", () => {
	const schemas = largeStateRuns()[0]?.schemas as Record<
		string,
		{ properties: Record<string, { type?: string }> }
	>;
	expect(Object.keys(schemas.state_schema?.properties ?? {})).toHaveLength(60);
	expect(Object.keys(schemas.input_schema?.properties ?? {})).toContain(
		"company",
	);
	expect(Object.keys(schemas.output_schema?.properties ?? {})).toContain(
		"document",
	);
	expect(schemas.state_schema?.properties.retryCount?.type).toBe("integer");
	const values = capturedSource(largeStateRuns()).checkpoints({
		graphId,
		name: "r5",
	});
	expect(typeof values.at(-1)?.values?.retryCount).toBe("string");
});

test("a subgraph runs 7 namespaces at one step of run 3", () => {
	const source = capturedSource(largeStateRuns());
	const namespaces = new Set(
		source
			.checkpoints({ graphId, name: "r3" })
			.map((checkpoint) => checkpoint.namespace)
			.filter(Boolean),
	);
	expect(namespaces.size).toBe(7);
	const gatherers = source
		.tasks({ graphId, name: "r3" })
		.filter((task) => task.node === "gatherer");
	expect(new Set(gatherers.map((task) => task.step)).size).toBe(1);
	expect(gatherers.map((task) => `gatherer:${task.taskId}`).sort()).toEqual(
		[...namespaces].sort(),
	);
});

test("every run has model calls at the nodes that read the top-tier channels, one cached call without a marker", () => {
	const runs = largeStateRuns();
	for (const run of runs) expect(run.calls?.length).toBeGreaterThanOrEqual(1);
	const calls = runs.flatMap((run) => run.calls ?? []);
	const unmarkedCached = calls.filter((call) => {
		const marked = JSON.stringify(call.context).includes("cacheControl");
		return !marked && ChatUsage.of(call.usage, call.responseUsage).read > 0;
	});
	expect(unmarkedCached).toHaveLength(1);
	const source = capturedSource(runs);
	expect(source.modelCallSteps({ graphId, name: "r1" })).toContainEqual({
		node: "writer",
		step: 2,
	});
});

test("a run's state head says what its whole view says: each run's changed channels, the mismatches", () => {
	const runs = largeStateRuns();
	const source = capturedSource(runs);
	let changed = 0;
	for (const [index] of runs.entries()) {
		const name = `r${index + 1}`;
		const view = StateView.of(source, { graphId, name });
		expect(StateView.headOf(source, { graphId, name })).toEqual({
			runs: (view?.runs ?? []).map((run) => ({
				run: run.run,
				changed: run.changes.map((change) => change.channel),
			})),
			mismatches: view?.mismatches.length ?? 0,
		});
		changed += view?.runs.flatMap((run) => run.changes).length ?? 0;
	}
	expect(changed).toBeGreaterThan(0);
});
