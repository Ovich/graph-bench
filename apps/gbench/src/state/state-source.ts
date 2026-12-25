// What `state/` reads (graph-bench-state#D1, #D17): the records' checkpoint states, task inputs and results, schemas.
// Kept as one port so the readers test against the captured fixtures (graph-bench-state#D26).

export interface RunRef {
	graphId: string;
	name: string;
}

export interface ThreadRef {
	graphId: string;
	threadId: string;
}

/** One checkpoint, its state resolved whole. */
export interface CheckpointState {
	checkpointId: string;
	parentId: string | null;
	/** "" is the root; a subgraph's is `<node>:<task id>` as LangGraph gives it */
	namespace: string;
	step: number;
	source: string | null;
	next: string[];
	values: Record<string, unknown> | null;
}

/** One task: the node, the state it read, the channels it wrote. */
export interface TaskState {
	taskId: string;
	namespace: string;
	node: string;
	step: number;
	input: unknown;
	result: Record<string, unknown> | null;
}

export interface GraphSchemas {
	state_schema?: unknown;
	input_schema?: unknown;
	output_schema?: unknown;
}

/** A run as `thread` lists it. */
export interface RunOnThread extends RunRef {
	threadId: string;
	status: string;
	startedAt: string;
	endedAt?: string;
	input?: unknown;
	calls: number;
	tokens: number | null;
	costUsd: number | null;
	readShare?: number | null;
	/** SH3-5: run by `run --seed` on the bench's own server of the original: its thread is not the project's server's */
	isSeeded?: true;
}

export interface StateSource {
	/** Whether two states hold the same in a channel, told without reading it; undefined when it cannot be. */
	isSameChannel?(
		before: object,
		after: object,
		channel: string,
	): boolean | undefined;
	/** A run's own steps say which channels were written, not what: no state between its first and its last is read. */
	marksOnly?: true;
	checkpoints(run: RunRef): CheckpointState[];
	tasks(run: RunRef): TaskState[];
	schemas(graphId: string): GraphSchemas | undefined;
	/** the runs on a thread, oldest first: their order is their turn (graph-bench-state#D18) */
	runsOfThread(thread: ThreadRef): RunOnThread[];
	threadOf(run: RunRef): ThreadRef | undefined;
	/** the node and step of each model call the run made: what ranks a channel read (graph-bench-large-state#D1) */
	modelCallSteps(run: RunRef): { node: string; step: number }[];
}
