// A run's state into the records (graph-bench-state#D1, #D2): from its stream's `checkpoints`, `tasks` and `custom`
// parts as they come, then from its thread's history, read whole at its end, for what the stream did not give
// (an outside run joined late, a replay). History is the root namespace only; subgraph states come from the stream.
import {
	type ServerConnection,
	type ThreadState,
	Threads,
} from "@graph-bench/langgraph";
import type { Records } from "../records";
import { HISTORY_PAGE_STATES, HISTORY_PAGES_MOST } from "./consts";

interface RunRef {
	graphId: string;
	name: string;
	threadId: string;
	runId: string;
}

type Payload = Record<string, unknown>;

const isPayload = (data: unknown): data is Payload =>
	typeof data === "object" && data !== null && !Array.isArray(data);

const stringList = (value: unknown): string[] =>
	Array.isArray(value) ? value.map(String) : [];

export function checkpointIdOf(config: unknown): string | undefined {
	if (!isPayload(config) || !isPayload(config.configurable)) return undefined;
	const id = config.configurable.checkpoint_id;
	return typeof id === "string" ? id : undefined;
}

/** One run's state parts, as its stream gives them; the step a namespace is at is the last checkpoint's. */
export class StreamedState {
	private readonly stepByNamespace = new Map<string, number>();

	constructor(
		private readonly records: Records,
		private readonly run: RunRef,
		private readonly now: () => string,
	) {}

	/** The step a task of the namespace runs in: the one after its last checkpoint. */
	nextStepOf(namespace: string): number {
		return (this.stepByNamespace.get(namespace) ?? -1) + 1;
	}

	checkpoint(namespace: string, data: Payload, checkpointId: string) {
		const metadata = isPayload(data.metadata) ? data.metadata : {};
		const step = typeof metadata.step === "number" ? metadata.step : 0;
		this.stepByNamespace.set(namespace, step);
		const parentId = checkpointIdOf(data.parent_config);
		this.records.state.addCheckpoint(this.run, {
			namespace,
			checkpointId,
			...(parentId ? { parentId } : {}),
			step,
			...(typeof metadata.source === "string"
				? { source: metadata.source }
				: {}),
			next: stringList(data.next),
			values: data.values,
			createdAt: this.now(),
		});
	}

	taskStarted(namespace: string, data: Payload) {
		this.records.state.addTaskInput(this.run, {
			taskId: String(data.id ?? ""),
			namespace,
			node: String(data.name ?? "?"),
			step: this.nextStepOf(namespace),
			input: data.input,
		});
	}

	taskEnded(namespace: string, data: Payload, error: string | undefined) {
		this.records.state.setTaskResult(this.run, {
			taskId: String(data.id ?? ""),
			namespace,
			node: String(data.name ?? "?"),
			step: this.nextStepOf(namespace) - 1,
			result: data.result,
			...(error ? { error } : {}),
		});
	}

	custom(namespace: string, value: unknown) {
		this.records.state.addCustomEvent(this.run, {
			namespace,
			step: this.nextStepOf(namespace),
			value,
		});
	}
}

/** The run's root checkpoints and task results from its thread's whole history (D1); kept where the stream gave them. */
export async function captureThreadHistory(
	records: Records,
	server: ServerConnection,
	run: RunRef,
	now: () => string,
): Promise<void> {
	const states = await wholeHistory(server, run.threadId);
	// oldest first, so the records keep the run's order
	for (const state of states.slice().reverse()) {
		if (state.metadata?.run_id !== run.runId) continue;
		takeHistoryState(records, run, state, now);
	}
}

function takeHistoryState(
	records: Records,
	run: RunRef,
	state: ThreadState,
	now: () => string,
) {
	const step =
		typeof state.metadata?.step === "number" ? state.metadata.step : 0;
	const namespace = state.checkpoint.checkpoint_ns ?? "";
	const parentId = state.parent_checkpoint?.checkpoint_id;
	records.state.addCheckpoint(run, {
		namespace,
		checkpointId: state.checkpoint.checkpoint_id,
		...(parentId ? { parentId } : {}),
		step,
		...(typeof state.metadata?.source === "string"
			? { source: state.metadata.source }
			: {}),
		next: state.next,
		values: state.values,
		createdAt: state.created_at ?? now(),
	});
	// a checkpoint's tasks are the ones that ran from it, in the next step
	for (const task of state.tasks ?? [])
		if (task.result !== undefined && task.result !== null)
			records.state.setTaskResult(run, {
				taskId: task.id,
				namespace,
				node: task.name,
				step: step + 1,
				result: task.result,
			});
}

/** Every state of the thread, newest first, page by page (bounded by `HISTORY_PAGES_MOST`). */
async function wholeHistory(
	server: ServerConnection,
	threadId: string,
): Promise<ThreadState[]> {
	const states: ThreadState[] = [];
	let before: string | undefined;
	for (let page = 0; page < HISTORY_PAGES_MOST; page++) {
		const read = await Threads.history(server, threadId, {
			limit: HISTORY_PAGE_STATES,
			...(before ? { before } : {}),
		});
		states.push(...read);
		if (read.length < HISTORY_PAGE_STATES) break;
		before = read.at(-1)?.checkpoint.checkpoint_id;
	}
	return states;
}
