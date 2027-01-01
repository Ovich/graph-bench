// Writes the large-state fixture (graph-bench-large-state#D9) into a scratch instance's records, for the verifiers:
// five runs `large_state/r1`…`r5` on one thread, their checkpoints, tasks, model calls and the graph's schemas. No key;
// the graph's server is a dead local port, never one a real server may hold.
// bun tests/large-state/write-large-state-records.ts --folder <project folder> --home <scratch home> [--server <url, default http://127.0.0.1:4499>]
import { parseArgs } from "node:util";
import { Records } from "../../apps/gbench/src/records";
import { largeStateRuns } from "../../apps/gbench/src/state/reading/state-fixtures.test-support";

const { values } = parseArgs({
	options: {
		folder: { type: "string" },
		home: { type: "string" },
		server: { type: "string", default: "http://127.0.0.1:4499" },
	},
});
if (!values.folder || !values.home) {
	console.error(
		"usage: --folder <project folder> --home <scratch home> [--server <url>]",
	);
	process.exit(2);
}
const records = Records.open(values.folder, {
	home: values.home,
	clock: () => new Date(),
});
type Part = { event: string; data: Record<string, unknown> };
type Configured =
	| { configurable: { checkpoint_id: string } }
	| null
	| undefined;

largeStateRuns().forEach((captured, index) => {
	const run = { graphId: captured.graph, name: `r${index + 1}` };
	const startedAt = `2026-12-06T12:0${index}:00.000Z`;
	records.runs.create({
		...run,
		threadId: captured.threadId,
		runId: `fixture-${run.name}`,
		startedBy: "graph-bench",
		byBench: true,
		input: captured.input,
		worktree: "",
		commit: "",
		status: "success",
		startedAt,
	});
	const steps = new Map<string, number>();
	for (const part of captured.stream as Part[]) {
		const namespace = part.event.split("|").slice(1).join("|");
		if (part.event.startsWith("checkpoints")) {
			const metadata = part.data.metadata as { source: string; step: number };
			const parent = (part.data.parent_config as Configured)?.configurable
				.checkpoint_id;
			steps.set(namespace, metadata.step);
			records.state.addCheckpoint(run, {
				namespace,
				checkpointId: (part.data.config as Configured)?.configurable
					.checkpoint_id as string,
				...(parent ? { parentId: parent } : {}),
				step: metadata.step,
				source: metadata.source,
				next: part.data.next as string[],
				values: part.data.values,
				createdAt: startedAt,
			});
		}
		if (part.event === "tasks") {
			const task = {
				taskId: part.data.id as string,
				namespace,
				node: part.data.name as string,
				step: (steps.get(namespace) ?? -1) + 1,
			};
			if ("input" in part.data)
				records.state.addTaskInput(run, { ...task, input: part.data.input });
			else
				records.state.setTaskResult(run, {
					...task,
					result: Object.fromEntries(part.data.result as [string, unknown][]),
				});
		}
	}
	for (const call of captured.calls ?? []) records.calls.add(run, call);
	records.runs.update(run, {
		endedAt: startedAt.replace(":00.000Z", ":30.000Z"),
	});
});
const first = largeStateRuns()[0];
if (first)
	records.graphs.upsert({
		graphId: first.graph,
		url: values.server as string,
		language: "python",
		state: "cant-reach",
	});
if (first?.schemas)
	records.state.setSchemas(first.graph, {
		stateSchema: first.schemas.state_schema,
		inputSchema: first.schemas.input_schema,
		outputSchema: first.schemas.output_schema,
	});
records.close();
console.log(
	`wrote large_state/r1…r5 into ${values.folder}'s records under ${values.home}`,
);
