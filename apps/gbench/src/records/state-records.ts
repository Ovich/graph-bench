// A run's state in the records (graph-bench-state#D1, #D3): per checkpoint and namespace its channels, `source`,
// `step`, `next` and parent; per task its input and result; custom stream parts with their step; a graph's schemas.
// Channel values are stored content-addressed, once per distinct value, so a growing channel does not multiply; a value
// is kept as a frame over blocks (recording-storage#1241), so a list channel's items are stored once across its versions.
// What the state means (diffs, writers, bounds) is `state/`'s.
import type { Database } from "bun:sqlite";
import { blocksOf } from "./blocks";

interface RunRef {
	graphId: string;
	name: string;
}

/** A value split by channel (a state object's keys); a value that is no object is kept whole. */
type ChannelValues = Record<string, unknown>;

interface CheckpointStateCreation {
	namespace: string;
	checkpointId: string;
	parentId?: string;
	step: number;
	/** `input`, `loop`, `update`, `fork` as LangGraph names it. */
	source?: string;
	next: string[];
	values: unknown;
	createdAt: string;
}

export interface CheckpointStateRecord extends CheckpointStateCreation {
	/** The values rebuilt from their blobs. */
	values: unknown;
}

interface TaskInputCreation {
	taskId: string;
	namespace: string;
	node: string;
	step: number;
	input: unknown;
}

export interface TaskIoRecord extends TaskInputCreation {
	/** Absent until the task ends, and for a task seen only in thread history. */
	input: unknown;
	/** `{channel: value}` as the task wrote it; absent while it runs. */
	result?: unknown;
	error?: string;
}

export interface CustomEventRecord {
	seq: number;
	namespace: string;
	step: number;
	value: unknown;
}

export interface GraphSchemasRecord {
	inputSchema?: unknown;
	outputSchema?: unknown;
	stateSchema?: unknown;
	configSchema?: unknown;
	contextSchema?: unknown;
	readAt: string;
}

/** The blobs' column for a value kept whole, never a channel name LangGraph allows (it starts with `__`). */
export const WHOLE_VALUE = "__whole__";

const isChannels = (value: unknown): value is ChannelValues =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const hashOf = (text: string): string =>
	new Bun.CryptoHasher("sha256").update(text).digest("hex");

/** The hashes of what counts as empty: told without reading a value. */
const EMPTY_HASHES = new Set(
	["", null, [], {}].map((value) => hashOf(JSON.stringify(value))),
);

/** The graphs a namespace is inside, without the tasks they ran as: `refine:<task id>` → `refine`. */
const levelOf = (namespace: string): string =>
	namespace
		.split("|")
		.map((part) => part.split(":")[0])
		.join("|");

/** Each channel's value stored once (D3); returns `{channel: hash}`. */
function storeBlobs(
	database: Database,
	value: unknown,
): Record<string, string> {
	const channels = isChannels(value) ? value : { [WHOLE_VALUE]: value };
	const blocks = blocksOf(database);
	const held = database.query<{ held: number }, [string]>(
		"SELECT 1 AS held FROM state_blobs WHERE hash = ?",
	);
	const hashes: Record<string, string> = {};
	for (const [channel, channelValue] of Object.entries(channels)) {
		if (channelValue === undefined) continue;
		const hash = hashOf(JSON.stringify(channelValue));
		if (!held.get(hash))
			database.run("INSERT INTO state_blobs (hash, value) VALUES (?, ?)", [
				hash,
				blocks.store(channelValue) ?? "null",
			]);
		hashes[channel] = hash;
	}
	return hashes;
}

/** The hashes of the states whose values are read when asked for. */
const hashesOf = new WeakMap<object, Record<string, string>>();

/** Whether a channel holds the same in two states, told without reading it; undefined when one was read whole. */
export function isSameChannel(
	before: object,
	after: object,
	channel: string,
): boolean | undefined {
	const [was, is] = [hashesOf.get(before), hashesOf.get(after)];
	return was && is && was[channel] === is[channel];
}

function blobsOf(
	database: Database,
	hashesText: string | null,
	/** The values read for one answer: most channels hold one value over many steps, read and held once. */
	held = new Map<string, unknown>(),
	/** Each value read only when asked for: a day of runs has thousands of states, and shows few of them. */
	lazily = false,
): unknown {
	if (hashesText === null) return undefined;
	const hashes = JSON.parse(hashesText) as Record<string, string>;
	const read = database.query<{ value: string }, [string]>(
		"SELECT value FROM state_blobs WHERE hash = ?",
	);
	const blocks = blocksOf(database);
	const blobValue = (hash: string) => {
		if (!held.has(hash))
			held.set(hash, blocks.load(read.get(hash)?.value ?? null));
		return held.get(hash);
	};
	if (WHOLE_VALUE in hashes) return blobValue(hashes[WHOLE_VALUE] as string);
	if (lazily) {
		const values = new Proxy(hashes, {
			get: (_, channel) =>
				Object.hasOwn(hashes, channel)
					? blobValue(hashes[channel as string] as string)
					: undefined,
		});
		hashesOf.set(values, hashes);
		return values;
	}
	return Object.fromEntries(
		Object.entries(hashes).map(([channel, hash]) => [channel, blobValue(hash)]),
	);
}

/** Of `{channel: hash}`, the channels that hold something; none of LangGraph's own, nor of a value that is no object. */
const filledIn = (hashesText: string): string[] =>
	Object.entries(JSON.parse(hashesText) as Record<string, string>).flatMap(
		([channel, hash]) =>
			channel.startsWith("__") || EMPTY_HASHES.has(hash) ? [] : [channel],
	);

interface CheckpointStateRow {
	namespace: string;
	checkpoint_id: string;
	parent_id: string | null;
	step: number;
	source: string | null;
	next: string;
	channels: string;
	created_at: string;
}

interface TaskIoRow {
	task_id: string;
	namespace: string;
	node: string;
	step: number;
	input: string | null;
	result: string | null;
	error: string | null;
}

export function stateReadsOf(database: Database) {
	return {
		/** The run's checkpoints with their state, in the order received, every namespace. */
		checkpointsOf: (run: RunRef, lazily = false): CheckpointStateRecord[] => {
			const held = new Map<string, unknown>();
			return database
				.query<CheckpointStateRow, [string, string]>(
					"SELECT * FROM checkpoint_states WHERE graph_id = ? AND run_name = ? ORDER BY rowid",
				)
				.all(run.graphId, run.name)
				.map((row) => ({
					namespace: row.namespace,
					checkpointId: row.checkpoint_id,
					...(row.parent_id === null ? {} : { parentId: row.parent_id }),
					step: row.step,
					...(row.source === null ? {} : { source: row.source }),
					next: JSON.parse(row.next) as string[],
					values: blobsOf(database, row.channels, held, lazily),
					createdAt: row.created_at,
				}));
		},
		/** The run's tasks with what they read and wrote, in the order started. */
		tasksOf: (run: RunRef, lazily = false): TaskIoRecord[] => {
			const held = new Map<string, unknown>();
			return database
				.query<TaskIoRow, [string, string]>(
					"SELECT * FROM task_io WHERE graph_id = ? AND run_name = ? ORDER BY rowid",
				)
				.all(run.graphId, run.name)
				.map((row) => ({
					taskId: row.task_id,
					namespace: row.namespace,
					node: row.node,
					step: row.step,
					input: blobsOf(database, row.input, held, lazily),
					...(row.result === null
						? {}
						: { result: blobsOf(database, row.result, held, lazily) }),
					...(row.error === null ? {} : { error: row.error }),
				}));
		},
		/**
		 * The channels that held something in the state before a step, the last time the run came to it; none where it never
		 * did. Read from the channels' hashes: no value is, however large.
		 */
		filledBefore: (
			run: RunRef,
			{ node, namespace }: Pick<TaskInputCreation, "node" | "namespace">,
		): string[] | undefined => {
			const before = database
				.query<
					{ namespace: string; channels: string },
					[string, string, string]
				>(
					`SELECT namespace, channels FROM checkpoint_states WHERE graph_id = ? AND run_name = ?
					AND EXISTS (SELECT 1 FROM json_each(next) WHERE value = ?) ORDER BY rowid DESC`,
				)
				.all(run.graphId, run.name, node)
				.find((each) => levelOf(each.namespace) === levelOf(namespace));
			return before && filledIn(before.channels);
		},
		/** The run's custom stream parts, in the order received. */
		customEventsOf: (run: RunRef): CustomEventRecord[] =>
			database
				.query<
					{ seq: number; namespace: string; step: number; value: string },
					[string, string]
				>(
					"SELECT seq, namespace, step, value FROM custom_events WHERE graph_id = ? AND run_name = ? ORDER BY seq",
				)
				.all(run.graphId, run.name)
				.map((row) => ({
					seq: row.seq,
					namespace: row.namespace,
					step: row.step,
					value: JSON.parse(row.value) as unknown,
				})),
		/** The graph's schemas as last read from its server; undefined when never read. */
		schemasOf: (graphId: string): GraphSchemasRecord | undefined => {
			const row = database
				.query<
					{
						input_schema: string | null;
						output_schema: string | null;
						state_schema: string | null;
						config_schema: string | null;
						context_schema: string | null;
						read_at: string;
					},
					[string]
				>("SELECT * FROM graph_schemas WHERE graph_id = ?")
				.get(graphId);
			if (!row) return undefined;
			const schemas: GraphSchemasRecord = { readAt: row.read_at };
			const fields = {
				inputSchema: row.input_schema,
				outputSchema: row.output_schema,
				stateSchema: row.state_schema,
				configSchema: row.config_schema,
				contextSchema: row.context_schema,
			};
			for (const [field, text] of Object.entries(fields))
				if (text !== null)
					schemas[field as keyof typeof fields] = JSON.parse(text);
			return schemas;
		},
	};
}

export function stateWritesOf(database: Database, now: () => string) {
	return {
		...stateReadsOf(database),
		/** The run as with no step kept; its values stay until a purge sweeps them. */
		removeSteps: (run: RunRef) => {
			for (const table of [
				"tasks",
				"checkpoints",
				"checkpoint_states",
				"task_io",
				"custom_events",
			])
				database.run(
					`DELETE FROM ${table} WHERE graph_id = ? AND run_name = ?`,
					[run.graphId, run.name],
				);
		},
		/** A checkpoint once; the same id again (the stream, then the thread's history) keeps the first. */
		addCheckpoint: (run: RunRef, checkpoint: CheckpointStateCreation) => {
			database.run(
				"INSERT OR IGNORE INTO checkpoint_states (graph_id, run_name, namespace, checkpoint_id, parent_id, step, source, next, channels, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
				[
					run.graphId,
					run.name,
					checkpoint.namespace,
					checkpoint.checkpointId,
					checkpoint.parentId ?? null,
					checkpoint.step,
					checkpoint.source ?? null,
					JSON.stringify(checkpoint.next),
					JSON.stringify(storeBlobs(database, checkpoint.values)),
					checkpoint.createdAt,
				],
			);
		},
		/** A task as it starts, with the state it read. */
		addTaskInput: (run: RunRef, task: TaskInputCreation) => {
			database.run(
				"INSERT OR IGNORE INTO task_io (graph_id, run_name, task_id, namespace, node, step, input) VALUES (?, ?, ?, ?, ?, ?, ?)",
				[
					run.graphId,
					run.name,
					task.taskId,
					task.namespace,
					task.node,
					task.step,
					JSON.stringify(storeBlobs(database, task.input)),
				],
			);
		},
		/**
		 * A task's result as it ends (`{channel: value}`, D2); a task seen first here (the thread's history) is added with
		 * no input. A result already held is kept.
		 */
		setTaskResult: (
			run: RunRef,
			task: Omit<TaskInputCreation, "input"> & {
				result: unknown;
				error?: string;
			},
		) => {
			const result =
				task.result === undefined || task.result === null
					? null
					: JSON.stringify(storeBlobs(database, task.result));
			database.run(
				`INSERT INTO task_io (graph_id, run_name, task_id, namespace, node, step, result, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
				ON CONFLICT (graph_id, run_name, task_id) DO UPDATE SET result = COALESCE(task_io.result, excluded.result), error = COALESCE(task_io.error, excluded.error)`,
				[
					run.graphId,
					run.name,
					task.taskId,
					task.namespace,
					task.node,
					task.step,
					result,
					task.error ?? null,
				],
			);
		},
		addCustomEvent: (
			run: RunRef,
			event: { namespace: string; step: number; value: unknown },
		) => {
			database.run(
				"INSERT INTO custom_events (graph_id, run_name, namespace, step, value) VALUES (?, ?, ?, ?, ?)",
				[
					run.graphId,
					run.name,
					event.namespace,
					event.step,
					JSON.stringify(event.value ?? null),
				],
			);
		},
		/** The graph's schemas as its server gives them (`/assistants/{id}/schemas`), replacing the last read. */
		setSchemas: (
			graphId: string,
			schemas: Omit<GraphSchemasRecord, "readAt">,
		) => {
			const text = (value: unknown) =>
				value === undefined || value === null ? null : JSON.stringify(value);
			database.run(
				"INSERT OR REPLACE INTO graph_schemas (graph_id, input_schema, output_schema, state_schema, config_schema, context_schema, read_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
				[
					graphId,
					text(schemas.inputSchema),
					text(schemas.outputSchema),
					text(schemas.stateSchema),
					text(schemas.configSchema),
					text(schemas.contextSchema),
					now(),
				],
			);
		},
	};
}
