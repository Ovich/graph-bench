// A run's state into the records (graph-bench-state#D1, #D2): from its stream's `checkpoints`, `tasks` and `custom`
// parts as they come, then from its thread's history, read whole at its end, for what the stream did not give
// (an outside run joined late, a replay). History is the root namespace only; subgraph states come from the stream.
import {
	type ServerConnection,
	type ThreadState,
	Threads,
} from "@graph-bench/langgraph";
import { NO_TIME, type Records } from "../records";
import {
	HISTORY_PAGE_STATES,
	HISTORY_PAGES_MOST,
	MS_FROM_1582_TO_1970,
} from "./consts";
import { jsonOf } from "./given-values";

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

export function errorText(data: unknown): string {
	// the JS server gives a task's error as JSON in a string, its kind under `name`
	const parsed = typeof data === "string" && jsonOf(data);
	if (parsed) return parsed.ok ? errorText(parsed.value) : String(data);
	const { name, error = name, message } = isPayload(data) ? data : {};
	return [error, message].filter(Boolean).join(": ") || JSON.stringify(data);
}

export function checkpointIdOf(config: unknown): string | undefined {
	if (!isPayload(config) || !isPayload(config.configurable)) return undefined;
	const id = config.configurable.checkpoint_id;
	return typeof id === "string" ? id : undefined;
}

/** When a checkpoint was made, by its own id where that tells (LangGraph's, a UUID of version 6). */
export function timeOfCheckpoint(id: string): string {
	const [high, middle, low] = id.split("-");
	if (id.length !== 36 || !high || !middle || low?.[0] !== "6") return NO_TIME;
	const ticks = BigInt(`0x${high}${middle}${low.slice(1)}`);
	return new Date(Number(ticks / 10_000n) - MS_FROM_1582_TO_1970).toISOString();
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
			createdAt: this.now() || timeOfCheckpoint(checkpointId),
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
			step: this.nextStepOf(namespace),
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

/** The run's root checkpoints and task results from its thread's whole history (D1), and its last failed task's error. */
export async function captureThreadHistory(
	records: Records,
	server: ServerConnection,
	run: RunRef,
	now: () => string,
): Promise<string | undefined> {
	const states = await wholeHistory(server, run.threadId);
	const ofRun = states.filter((state) => state.metadata?.run_id === run.runId);
	const known = new Map(
		records.tasks.list(run).map((task) => [task.taskId, task]),
	);
	// oldest first, so the records keep the run's order
	for (const state of ofRun.slice().reverse()) {
		takeHistoryState(records, run, state, now);
		takeHistoryTasks(records, run, state, known, now);
	}
	// the run's last root state holds its final values: what the stream's last `values` part may not have given (#fix-run-complete)
	const last = ofRun.find(
		(state) => (state.checkpoint.checkpoint_ns ?? "") === "",
	);
	if (last) records.runs.update(run, { values: last.values });
	return records.tasks.list(run).findLast(({ error }) => error)?.error;
}

/**
 * A root checkpoint's tasks (the nodes that ran from it, in the next step) where the stream did not give them, or not
 * their failure (#fix-run-complete): a stream that closed before its last parts leaves the run's last nodes out. The
 * history does not say when a task ended: the step's checkpoint does, on reading (`withStepTimes`).
 */
function takeHistoryTasks(
	records: Records,
	run: RunRef,
	state: ThreadState,
	known: Map<string, { error?: string }>,
	now: () => string,
) {
	if ((state.checkpoint.checkpoint_ns ?? "") !== "") return;
	const step =
		typeof state.metadata?.step === "number" ? state.metadata.step : 0;
	const at = state.created_at ?? now();
	for (const task of state.tasks ?? []) {
		// the input checkpoint's `__start__` task is the graph's entry, never a node the run ran (#fix-nodes-start)
		if (task.name.startsWith("__")) continue;
		if (!known.has(task.id)) {
			records.tasks.add(run, {
				namespace: "",
				node: task.name,
				taskId: task.id,
				step: step + 1,
				startedAt: at,
			});
			known.set(task.id, {});
		}
		if (task.error && !known.get(task.id)?.error)
			records.tasks.end(run, task.id, { error: errorText(task.error) });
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

/** A run's states of its thread's history, oldest first; a run that resumed the thread starts with the state it went on from. */
function statesOfRun(history: ThreadState[], runId: string): ThreadState[] {
	const own = history
		.filter((state) => state.metadata?.run_id === runId)
		.reverse();
	const [first] = own;
	const from =
		first && first.metadata?.source !== "input"
			? history.find(
					(state) =>
						state.checkpoint.checkpoint_id ===
						first.parent_checkpoint?.checkpoint_id,
				)
			: undefined;
	return from && !own.includes(from) ? [from, ...own] : own;
}

/**
 * The root nodes an outside run ran, read from its thread's history where its states name them (`next`), and the
 * records have none at that step (`recorded`: `<step> <node>`). Only this run's states count (findings#2.3).
 */
export function nodesRanInHistory(
	history: ThreadState[],
	runId: string,
	recorded: string[],
): { node: string; step: number; checkpointId: string; createdAt?: string }[] {
	const known = new Set(recorded);
	return statesOfRun(history, runId).flatMap((state) => {
		const step =
			(typeof state.metadata?.step === "number" ? state.metadata.step : 0) + 1;
		// each checkpoint names the nodes that ran next from it; a finished one lists no tasks (Python)
		return state.next
			.filter((node) => node !== "__start__" && !known.has(`${step} ${node}`))
			.map((node) => ({
				node,
				step,
				checkpointId: state.checkpoint.checkpoint_id,
				...(state.created_at ? { createdAt: state.created_at } : {}),
			}));
	});
}
