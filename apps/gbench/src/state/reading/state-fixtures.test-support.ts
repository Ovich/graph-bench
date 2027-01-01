// The captured runs of graph-bench-state#D26 read as `StateSource`, as the records will hold them.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CallCreation } from "../../records/reader";
import type {
	CheckpointState,
	RunOnThread,
	StateSource,
	TaskState,
} from "./state-source";

interface StreamPart {
	event: string;
	data: Record<string, unknown>;
}

export interface CapturedRun {
	graph: string;
	threadId: string;
	input: unknown;
	stream: StreamPart[];
	schemas: Record<string, unknown>;
	/** The model calls the run recorded, as the records' `calls.add` takes them (the large-state fixture only). */
	calls?: CallCreation[];
}

function namespaceOf(event: string): string {
	return event.split("|").slice(1).join("|");
}

function capturedState(run: CapturedRun) {
	const checkpoints: CheckpointState[] = [];
	const tasks = new Map<string, TaskState>();
	const stepOf = new Map<string, number>();
	for (const part of run.stream) {
		const namespace = namespaceOf(part.event);
		if (part.event.startsWith("checkpoints")) {
			const data = part.data as {
				config?: { configurable: { checkpoint_id: string } };
				parent_config?: { configurable: { checkpoint_id: string } } | null;
				values: Record<string, unknown>;
				metadata: { source: string; step: number };
				next: string[];
			};
			stepOf.set(namespace, data.metadata.step);
			checkpoints.push({
				checkpointId:
					data.config?.configurable.checkpoint_id ??
					`${namespace}#${data.metadata.step}`,
				parentId: data.parent_config?.configurable.checkpoint_id ?? null,
				namespace,
				step: data.metadata.step,
				source: data.metadata.source,
				next: data.next,
				values: data.values,
			});
		}
		if (part.event.startsWith("tasks")) {
			const data = part.data as {
				id: string;
				name: string;
				input?: unknown;
				result?: [string, unknown][] | Record<string, unknown>;
			};
			const known = tasks.get(data.id);
			const result = Array.isArray(data.result)
				? Object.fromEntries(data.result)
				: data.result;
			tasks.set(data.id, {
				taskId: data.id,
				namespace,
				node: data.name,
				step: known?.step ?? (stepOf.get(namespace) ?? -1) + 1,
				input: known?.input ?? data.input ?? null,
				result: result ?? known?.result ?? null,
			});
		}
	}
	return { checkpoints, tasks: [...tasks.values()] };
}

/** One or more captured runs (a thread's turns, in order) as a source; run names r1, r2, … */
export function capturedSource(runs: CapturedRun[]): StateSource {
	const states = runs.map(capturedState);
	const indexOf = (name: string) => Number(name.slice(1)) - 1;
	const runOnThread = (run: CapturedRun, index: number): RunOnThread => ({
		graphId: run.graph,
		name: `r${index + 1}`,
		threadId: run.threadId,
		status: "success",
		startedAt: `2026-12-06T12:00:0${index}Z`,
		input: run.input,
		calls: 0,
		tokens: null,
		costUsd: null,
	});
	return {
		checkpoints: (run) => states[indexOf(run.name)]?.checkpoints ?? [],
		tasks: (run) => states[indexOf(run.name)]?.tasks ?? [],
		schemas: (graphId) => runs.find((run) => run.graph === graphId)?.schemas,
		runsOfThread: (thread) =>
			runs
				.map(runOnThread)
				.filter(
					(run) =>
						run.threadId === thread.threadId && run.graphId === thread.graphId,
				),
		// a model call's chunks carry its node and step in their metadata
		modelCallSteps: (run) => {
			const recorded = runs[indexOf(run.name)]?.calls;
			if (recorded) return recorded.map(({ node, step }) => ({ node, step }));
			const seen = new Map<string, { node: string; step: number }>();
			for (const part of runs[indexOf(run.name)]?.stream ?? []) {
				if (!part.event.startsWith("messages")) continue;
				const metadata = (part.data as unknown as unknown[])[1] as
					| { langgraph_node?: string; langgraph_step?: number }
					| undefined;
				if (metadata?.langgraph_node === undefined) continue;
				const step = metadata.langgraph_step ?? 0;
				seen.set(`${metadata.langgraph_node}@${step}`, {
					node: metadata.langgraph_node,
					step,
				});
			}
			return [...seen.values()];
		},
		threadOf: (run) => {
			const captured = runs[indexOf(run.name)];
			return captured
				? { graphId: captured.graph, threadId: captured.threadId }
				: undefined;
		},
	};
}

/** The large-state fixture (graph-bench-large-state#D9): five runs on one `large_state` thread, ≈60 channels, each with its model calls. */
export function largeStateRuns(): CapturedRun[] {
	return JSON.parse(
		readFileSync(join(import.meta.dir, "fixtures", "large-state.json"), "utf8"),
	) as CapturedRun[];
}

/** A run whose changes span every tier, a subgraph's too (graph-bench-large-state#D1). */
const checkpointAt = (
	namespace: string,
	step: number,
	values: Record<string, unknown>,
	source = "loop",
): CheckpointState => ({
	checkpointId: `${namespace}#${step}`,
	parentId: null,
	namespace,
	step,
	source,
	next: [],
	values,
});
export const rankingSource: StateSource = {
	checkpoints: () => [
		checkpointAt("", -1, { question: "q" }, "input"),
		checkpointAt("sub:abcdef12", 0, { notes: ["a"], scratch: 1 }),
		checkpointAt("sub:abcdef12", 1, { notes: ["a", "b"], scratch: 2 }),
		checkpointAt("", 1, {
			question: "q?",
			answer: "yes",
			draft: "a long draft text",
			scratch: 99,
			big: "x".repeat(50),
		}),
	],
	tasks: () => [
		{
			taskId: "t1",
			namespace: "",
			node: "think",
			step: 1,
			input: { draft: "" },
			result: { answer: "yes", draft: "a long draft text" },
		},
	],
	schemas: () => ({
		state_schema: { properties: {} },
		input_schema: { properties: { question: {} } },
		output_schema: { properties: { answer: {} } },
	}),
	runsOfThread: () => [
		{
			graphId: "g",
			name: "r1",
			threadId: "t",
			status: "success",
			startedAt: "2026-12-06T12:00:00Z",
			calls: 1,
			tokens: null,
			costUsd: null,
		},
	],
	threadOf: () => ({ graphId: "g", threadId: "t" }),
	modelCallSteps: () => [{ node: "think", step: 1 }],
};
