// The capture hook's lines folded into captured calls (capture-hook#D5, #D24; the format is `capture/FORMAT.md`): a call
// opens at its `start`, takes its request body, response head and chunks, and is complete at its `done`.
import type { CapturedCallCreation } from "../records";
import { CAPTURE_INCOMPLETE } from "./consts";

type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields =>
	typeof value === "object" && value !== null && !Array.isArray(value);
const textOf = (value: unknown): string | undefined =>
	typeof value === "string" ? value : undefined;
/** A start line's labels, kept as strings. */
const labelsOf = (value: unknown): { labels?: string[] } => {
	const labels = Array.isArray(value)
		? value.filter(
				(each): each is string => typeof each === "string" && each.length > 0,
			)
		: [];
	return labels.length ? { labels } : {};
};
const numberOf = (value: unknown): number | undefined =>
	typeof value === "number" && Number.isFinite(value) ? value : undefined;
const headersOf = (value: unknown): Record<string, string> =>
	isFields(value)
		? Object.fromEntries(
				Object.entries(value).map(([name, held]) => [name, String(held)]),
			)
		: {};
const bytesOf = (value: unknown): Buffer | undefined =>
	typeof value === "string" ? Buffer.from(value, "base64") : undefined;
const isoOf = (epochMs: number | undefined): string | undefined =>
	epochMs === undefined ? undefined : new Date(epochMs).toISOString();

interface OpenCall {
	start: Fields;
	/** Where the file's `start` line begins, the earliest byte a later read must come back to while the call is open. */
	startOffset: number;
	requestBody?: Buffer;
	status?: number;
	responseHeaders?: Record<string, string>;
	firstByteAt?: number;
	chunks: Buffer[];
}

/**
 * A call without the server's run id is keyed by its invoke (`root_run_id`, the root entry's run in any project,
 * store-capture §3); in an app project (app-project#1261 §4) one with neither by its process and thread.
 */
function runKeyOf(start: Fields, app: boolean) {
	const runId = textOf(start.run_id) ?? textOf(start.root_run_id);
	if (runId || !app) return { runId };
	const thread = textOf(start.thread_id) ?? "no-thread";
	return {
		runId: `${numberOf(start.pid) ?? 0}:${thread}`,
		groupedByProcess: true,
	};
}

/** A node of a graph invoked inside another's node reads `soft-skills › rate`: its calls stay in the outer run. */
function nestedNodeOf(start: Fields): string | undefined {
	const node = textOf(start.node);
	const graph = textOf(start.graph_id);
	const root = textOf(start.root_graph_id);
	return node && graph && root && graph !== root ? `${graph} › ${node}` : node;
}

function callOf(
	open: OpenCall,
	done: { at?: number; error?: string },
	app: boolean,
): CapturedCallCreation {
	const { start } = open;
	const sentAt = numberOf(start.t) ?? 0;
	// a call made in the app's own process, the server's run id absent: named as an app's are
	const inApp = app || !textOf(start.run_id);
	return {
		id: `${textOf(start.id)}@${sentAt}`,
		...runKeyOf(start, app),
		threadId: textOf(start.thread_id),
		assistantId:
			textOf(start.assistant_id) ??
			(inApp
				? (textOf(start.root_graph_id) ?? textOf(start.graph_id))
				: undefined),
		node: inApp ? nestedNodeOf(start) : textOf(start.node),
		checkpointNs: textOf(start.checkpoint_ns),
		taskId: textOf(start.task_id),
		step: numberOf(start.step),
		host: textOf(start.host) ?? "",
		path: textOf(start.path) ?? "",
		status: open.status,
		requestHeaders: headersOf(start.request_headers),
		requestBody: open.requestBody,
		responseHeaders: open.responseHeaders,
		responseBody: open.chunks.length ? Buffer.concat(open.chunks) : undefined,
		startedAt: isoOf(sentAt) as string,
		firstByteAt: isoOf(open.firstByteAt),
		doneAt: isoOf(done.at),
		retry: numberOf(start.retry) ?? 0,
		error: done.error,
		pid: numberOf(start.pid) ?? 0,
		...labelsOf(start.labels),
		...(textOf(start.entry) ? { entry: textOf(start.entry) } : {}),
	};
}

/** One capture file's calls in the making. */
export class CaptureCallsFold {
	private readonly open = new Map<string, OpenCall>();
	private exited = false;

	/** `app`: the file belongs to an app project (app-project#1261), its calls keyed without the server's run id. */
	constructor(private readonly app = false) {}

	/** A line of the file, parsed, at the byte its line begins; the call it completes, when it does. */
	take(line: unknown, lineOffset: number): CapturedCallCreation | undefined {
		if (!isFields(line)) return undefined;
		const id = textOf(line.id);
		switch (line.type) {
			case "start":
				if (id !== undefined && typeof line.t === "number")
					this.open.set(id, {
						start: line,
						startOffset: lineOffset,
						chunks: [],
					});
				return undefined;
			case "request_body": {
				const call = id === undefined ? undefined : this.open.get(id);
				if (call) call.requestBody = bytesOf(line.b64);
				return undefined;
			}
			case "response": {
				const call = id === undefined ? undefined : this.open.get(id);
				if (!call) return undefined;
				call.status = numberOf(line.status);
				call.responseHeaders = headersOf(line.response_headers);
				call.firstByteAt = numberOf(line.t);
				return undefined;
			}
			case "chunk": {
				const call = id === undefined ? undefined : this.open.get(id);
				const bytes = bytesOf(line.b64);
				if (call && bytes) call.chunks.push(bytes);
				return undefined;
			}
			case "done": {
				const call = id === undefined ? undefined : this.open.get(id);
				if (id === undefined || !call) return undefined;
				this.open.delete(id);
				return callOf(
					call,
					{ at: numberOf(line.t), error: textOf(line.error) },
					this.app,
				);
			}
			case "status":
				if (line.phase === "exit") this.exited = true;
				return undefined;
			default:
				return undefined;
		}
	}

	/** The byte before which every line is settled: a call still open holds the file's read back to its `start`. */
	settledBefore(endOfRead: number): number {
		const starts = [...this.open.values()].map((call) => call.startOffset);
		return Math.min(endOfRead, ...starts);
	}

	/** The process ended (its `exit` line, or its pid gone): what is still open is kept as incomplete. */
	endedCalls(processIsGone: boolean): CapturedCallCreation[] {
		if (!this.exited && !processIsGone) return [];
		const incomplete = [...this.open.values()].map((call) =>
			callOf(call, { error: CAPTURE_INCOMPLETE }, this.app),
		);
		this.open.clear();
		return incomplete;
	}
}
