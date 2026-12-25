// Threads and runs on an Agent Server, in LangGraph's words (see-graph §3 *runs*, #D2): create, search and read
// threads; start a run's stream, join it again by its last event id; list and read runs; an interrupt and its resume.
import { type ServerConnection, ServerRefused } from "../agent-server";
import {
	RUNS_LIST_PAGE,
	RUNS_REQUEST_TIMEOUT_MS,
	THREADS_SEARCH_LIMIT_DEFAULT,
} from "./consts";
import {
	type OpenedEventStream,
	openEventStream,
} from "./event-stream-request";
import { serverSentEventsOf } from "./server-sent-events";

export type ThreadStatus = "idle" | "busy" | "interrupted" | "error";

export interface Thread {
	thread_id: string;
	status: ThreadStatus;
	created_at: string;
	updated_at: string;
	metadata: Record<string, unknown>;
	values?: unknown;
	interrupts?: Record<string, Array<{ id?: string; value?: unknown }>>;
}

export interface ThreadTask {
	id: string;
	name: string;
	error?: unknown;
	interrupts: Array<{ id?: string; value?: unknown }>;
	path?: unknown[];
	/** `{channel: value}` as the task wrote it, when the server gives it. */
	result?: unknown;
	/** A subgraph task's own state, read with `subgraphs`; none before it has a checkpoint. */
	state?: ThreadState | null;
}

/** `/threads/{id}/state` and each entry of its history: a checkpoint's values and what runs next. */
export interface ThreadState {
	values: unknown;
	next: string[];
	tasks: ThreadTask[];
	checkpoint: {
		thread_id: string;
		checkpoint_ns: string;
		checkpoint_id: string;
	};
	parent_checkpoint?: { checkpoint_id?: string } | null;
	metadata: Record<string, unknown>;
	created_at: string | null;
}

export type RunStatus =
	| "pending"
	| "running"
	| "error"
	| "success"
	| "timeout"
	| "interrupted";

export interface Run {
	run_id: string;
	thread_id: string;
	assistant_id: string;
	status: RunStatus;
	created_at: string;
	updated_at: string;
	metadata: Record<string, unknown>;
	kwargs?: unknown;
}

/** One part of a run's stream: `updates|<ns>|<ns>` read as the mode and its namespace. */
export interface StreamPart {
	id?: string;
	event: string;
	namespace: string[];
	data: unknown;
}

export type StreamMode =
	| "values"
	| "updates"
	| "messages"
	| "messages-tuple"
	| "events"
	| "debug"
	| "tasks"
	| "checkpoints"
	| "custom";

/**
 * A run's start: its input, or a `Command`: a resume (`input: null` resumes a static interrupt, #1128), a `goto` that
 * sends one node its input (run-node#1247), as `Send(node, input)`, or a `goto` that runs one node on the thread's state
 * as it stands, as `Command(goto=node)`.
 */
export type RunStart = {
	assistantId: string;
	streamMode: StreamMode[];
	streamSubgraphs: boolean;
	streamResumable: boolean;
	metadata: Record<string, unknown>;
	interruptBefore?: string[];
	interruptAfter?: string[];
	/** run-config#1254: the run's config, its `configurable` as the case gives it; T139: its recursion limit as recorded. */
	config?: { configurable: Record<string, unknown>; recursion_limit?: number };
	/** What becomes of the run once nobody reads its stream: it goes on, unless this says cancel. */
	onDisconnect?: "cancel" | "continue";
	/** Ends the stream's read; the run itself does as `onDisconnect` says. */
	signal?: AbortSignal;
} & (
	| { input: unknown }
	| {
			command:
				| { resume: unknown }
				| { goto: { node: string; input: unknown } }
				| { goto: string };
	  }
);

async function requestJson(
	server: ServerConnection,
	path: string,
	init: { method?: "GET" | "POST"; body?: unknown } = {},
): Promise<unknown> {
	let response: Response;
	try {
		response = await fetch(`${server.url}${path}`, {
			method: init.method ?? "GET",
			headers: { ...server.headers, "content-type": "application/json" },
			body: init.body === undefined ? undefined : JSON.stringify(init.body),
			signal: AbortSignal.timeout(RUNS_REQUEST_TIMEOUT_MS),
		});
	} catch (error) {
		throw new ServerRefused(path, 0, error);
	}
	if (!response.ok) throw new ServerRefused(path, response.status);
	return response.json();
}

const threadPath = (threadId: string) =>
	`/threads/${encodeURIComponent(threadId)}`;

/** `metadata.graph_id` lets the thread's state be written before any run on it (run-node#1247); a thread id given is
 * taken, the thread kept as it is when the server holds it already. */
async function create(
	server: ServerConnection,
	metadata?: Record<string, unknown>,
	threadId?: string,
): Promise<Thread> {
	return (await requestJson(server, "/threads", {
		method: "POST",
		body: {
			...(metadata ? { metadata } : {}),
			...(threadId ? { thread_id: threadId, if_exists: "do_nothing" } : {}),
		},
	})) as Thread;
}

async function search(
	server: ServerConnection,
	opts: {
		limit?: number;
		offset?: number;
		sortBy?: "updated_at" | "created_at";
		metadata?: Record<string, unknown>;
	} = {},
): Promise<Thread[]> {
	return (await requestJson(server, "/threads/search", {
		method: "POST",
		body: {
			limit: opts.limit ?? THREADS_SEARCH_LIMIT_DEFAULT,
			offset: opts.offset ?? 0,
			sort_by: opts.sortBy ?? "updated_at",
			sort_order: "desc",
			...(opts.metadata ? { metadata: opts.metadata } : {}),
		},
	})) as Thread[];
}

async function get(
	server: ServerConnection,
	threadId: string,
): Promise<Thread> {
	return (await requestJson(server, threadPath(threadId))) as Thread;
}

async function state(
	server: ServerConnection,
	threadId: string,
	/** `subgraphs`: each pending subgraph task's own state too, at any depth. */
	opts: { subgraphs?: boolean } = {},
): Promise<ThreadState> {
	return (await requestJson(
		server,
		`${threadPath(threadId)}/state${opts.subgraphs ? "?subgraphs=true" : ""}`,
	)) as ThreadState;
}

async function history(
	server: ServerConnection,
	threadId: string,
	/** `before`: a checkpoint id; the page of states older than it, newest first. */
	opts: { limit?: number; before?: string } = {},
): Promise<ThreadState[]> {
	return (await requestJson(server, `${threadPath(threadId)}/history`, {
		method: "POST",
		body: {
			...(opts.limit ? { limit: opts.limit } : {}),
			...(opts.before
				? { before: { configurable: { checkpoint_id: opts.before } } }
				: {}),
		},
	})) as ThreadState[];
}

/**
 * `POST /threads/{id}/state`: writes `values` as if the node `asNode` had just run (run-node#1247); with `checkpointNs`
 * (`<node>:<task id>`), into that subgraph's state, the parent's pending task of that id.
 */
async function writeState(
	server: ServerConnection,
	threadId: string,
	written: { values: unknown; asNode: string; checkpointNs?: string },
): Promise<void> {
	await requestJson(server, `${threadPath(threadId)}/state`, {
		method: "POST",
		body: {
			values: written.values,
			as_node: written.asNode,
			...(written.checkpointNs
				? { checkpoint: { checkpoint_ns: written.checkpointNs } }
				: {}),
		},
	});
}

export const Threads = { create, search, get, state, history, writeState };

/** `updates|outer:<id>|inner:<id>` → `updates` and its namespace. */
function streamPartOf(event: {
	id?: string;
	event: string;
	data: string;
}): StreamPart {
	const [mode = event.event, ...namespace] = event.event.split("|");
	let data: unknown = event.data;
	try {
		data = JSON.parse(event.data);
	} catch {
		// a part that is not JSON stays its text
	}
	return {
		...(event.id === undefined ? {} : { id: event.id }),
		event: mode,
		namespace,
		data,
	};
}

async function* streamOf(
	server: ServerConnection,
	path: string,
	init: {
		method: "GET" | "POST";
		body?: unknown;
		headers?: Record<string, string>;
		signal?: AbortSignal;
	},
): AsyncIterable<StreamPart> {
	let response: OpenedEventStream;
	try {
		response = await openEventStream(`${server.url}${path}`, {
			method: init.method,
			headers: {
				...server.headers,
				...init.headers,
				accept: "text/event-stream",
				"content-type": "application/json",
			},
			...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
			...(init.signal ? { signal: init.signal } : {}),
		});
	} catch (error) {
		if (init.signal?.aborted) return;
		throw new ServerRefused(path, 0, error);
	}
	if (response.status < 200 || response.status >= 300) {
		await response.body.cancel();
		throw new ServerRefused(path, response.status);
	}
	// a queued run sends nothing until a worker takes it; its id is in the headers, so a slow start is never a lost run
	const runId =
		init.method === "POST"
			? /\/runs\/([^/]+)$/.exec(response.contentLocation ?? "")?.[1]
			: undefined;
	if (runId)
		yield { event: "metadata", namespace: [], data: { run_id: runId } };
	try {
		for await (const event of serverSentEventsOf(response.body))
			yield streamPartOf(event);
	} catch (error) {
		if (!init.signal?.aborted) throw error;
	}
}

function start(
	server: ServerConnection,
	threadId: string,
	run: RunStart,
): AsyncIterable<StreamPart> {
	const body = {
		assistant_id: run.assistantId,
		...("command" in run ? { command: run.command } : { input: run.input }),
		stream_mode: run.streamMode,
		stream_subgraphs: run.streamSubgraphs,
		stream_resumable: run.streamResumable,
		on_disconnect: run.onDisconnect ?? "continue",
		metadata: run.metadata,
		...(run.interruptBefore ? { interrupt_before: run.interruptBefore } : {}),
		...(run.interruptAfter ? { interrupt_after: run.interruptAfter } : {}),
		...(run.config ? { config: run.config } : {}),
	};
	return streamOf(server, `${threadPath(threadId)}/runs/stream`, {
		method: "POST",
		body,
		signal: run.signal,
	});
}

/** A run's stream again, from after `lastEventId` (#1115); a late join gives the run's own modes only (#1131). */
function join(
	server: ServerConnection,
	threadId: string,
	runId: string,
	opts: { lastEventId?: string; signal?: AbortSignal } = {},
): AsyncIterable<StreamPart> {
	return streamOf(
		server,
		`${threadPath(threadId)}/runs/${encodeURIComponent(runId)}/stream`,
		{
			method: "GET",
			headers: opts.lastEventId ? { "last-event-id": opts.lastEventId } : {},
			signal: opts.signal,
		},
	);
}

export const RunStream = { start, join };

/** Every run of a thread, oldest first, each once. */
async function list(
	server: ServerConnection,
	threadId: string,
): Promise<Run[]> {
	const runs = new Map<string, Run>();
	for (let offset = 0; ; offset += RUNS_LIST_PAGE) {
		const page = (await requestJson(
			server,
			`${threadPath(threadId)}/runs?limit=${RUNS_LIST_PAGE}&offset=${offset}`,
		)) as Run[];
		for (const run of page) runs.set(run.run_id, run);
		if (page.length < RUNS_LIST_PAGE) break;
	}
	return [...runs.values()]
		.reverse()
		.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
}

async function getRun(
	server: ServerConnection,
	threadId: string,
	runId: string,
): Promise<Run> {
	return (await requestJson(
		server,
		`${threadPath(threadId)}/runs/${encodeURIComponent(runId)}`,
	)) as Run;
}

export const Runs = { list, get: getRun };

/** What a thread waits on: a static interrupt (`interrupt_before`/`_after`) carries no value; a dynamic one (`interrupt()`) does. */
export type PendingInterrupt =
	| { kind: "static"; node: string }
	| { kind: "dynamic"; node: string; value: unknown };

/**
 * Read from the thread, never the run, whose status stays `success` (#1128): the thread is `interrupted`;
 * a task holding an interrupt is dynamic, else the next node waits on a static one.
 * A `Command(goto=Send(node, …))` run on a thread whose state was written asks with no task in the state on LangGraph
 * Python (the Send is a pending write the state's tasks never read): its interrupt is only the thread's, at `gotoNode`.
 */
export function pendingInterruptOf(
	thread: Pick<Thread, "status" | "interrupts">,
	threadState: Pick<ThreadState, "next" | "tasks">,
	gotoNode?: string,
): PendingInterrupt | undefined {
	if (thread.status !== "interrupted") return undefined;
	const asking = threadState.tasks.find((task) => task.interrupts.length > 0);
	const first = asking?.interrupts[0];
	if (asking && first)
		return { kind: "dynamic", node: asking.name, value: first.value };
	const askedOnThread = Object.values(thread.interrupts ?? {}).flat()[0];
	if (gotoNode !== undefined && askedOnThread)
		return { kind: "dynamic", node: gotoNode, value: askedOnThread.value };
	const node = threadState.next[0];
	return node === undefined ? undefined : { kind: "static", node };
}

/** What a waiting thread asks: a dynamic interrupt's value; a static one asks nothing. */
export function payloadOf(interrupt: PendingInterrupt): unknown {
	switch (interrupt.kind) {
		case "dynamic":
			return interrupt.value;
		case "static":
			return undefined;
	}
}

/** How a run resumes an interrupt (#1128): a `Command` carrying the answer for a dynamic one, `input: null` for a static one. */
export function resumeStartOf(
	interrupt: PendingInterrupt,
	answer?: unknown,
): { command: { resume: unknown } } | { input: null } {
	return interrupt.kind === "dynamic"
		? { command: { resume: answer } }
		: { input: null };
}
