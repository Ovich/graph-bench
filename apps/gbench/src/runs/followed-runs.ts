// The instance follows every run it knows that still runs (D2, D17, D18, D19): its stream's parts into the records,
// and at its end what the thread says (status, interrupt), so a verb only reads the records and waits.
import type { GraphMark, RunStatus } from "@graph-bench/contracts";
import {
	payloadOf,
	pendingInterruptOf,
	RunStream,
	type ServerConnection,
	ServerRefused,
	Runs as ServerRuns,
	type StreamPart,
	Threads,
} from "@graph-bench/langgraph";
import { Calls } from "../calls";
import type { Records } from "../records";
import {
	ACTIVITY_LOOKBACK,
	REJOIN_PAUSE_MS,
	REJOINS_MOST,
	REPLAY_GAP_MS,
	RUNS_SCAN_MAX,
} from "./consts";
import { interruptWords, THREAD_GONE_WORDS } from "./run-words";
import {
	captureThreadHistory,
	checkpointIdOf,
	StreamedState,
} from "./state-capture";

export interface FollowedRun {
	graphId: string;
	name: string;
	threadId: string;
	runId: string;
	/** The bench's own run: its Activity rows are acts the page follows (D28). */
	byBench: boolean;
	/** run-node#1247: the node a `run --node` started at. */
	startedAtNode?: string;
}

type Payload = Record<string, unknown>;

const isPayload = (data: unknown): data is Payload =>
	typeof data === "object" && data !== null && !Array.isArray(data);

/** What a stream's `tasks`, `checkpoints` and `custom` parts carry, per namespace. */
class StreamReading {
	error: string | undefined;
	private readonly state: StreamedState;

	constructor(
		private readonly records: Records,
		private readonly run: FollowedRun,
		private readonly now: () => string,
	) {
		this.state = new StreamedState(records, run, now);
	}

	take(part: StreamPart) {
		const namespace = part.namespace.join("|");
		const data = part.data;
		if (part.id !== undefined)
			this.records.runs.update(this.run, { lastEventId: part.id });
		switch (part.event) {
			case "values":
				if (namespace === "")
					this.records.runs.update(this.run, { values: data });
				return;
			case "checkpoints":
				if (isPayload(data)) this.takeCheckpoint(namespace, data);
				return;
			case "tasks":
				if (isPayload(data)) this.takeTask(namespace, data);
				return;
			case "custom":
				this.state.custom(namespace, data);
				return;
			case "error":
				this.error = errorText(data);
				return;
			default:
				return;
		}
	}

	private takeCheckpoint(namespace: string, data: Payload) {
		const metadata = isPayload(data.metadata) ? data.metadata : {};
		const step = typeof metadata.step === "number" ? metadata.step : 0;
		const checkpointId = checkpointIdOf(data.config) ?? `${namespace}#${step}`;
		this.state.checkpoint(namespace, data, checkpointId);
		this.records.checkpoints.add(this.run, {
			namespace,
			checkpointId,
			...(checkpointIdOf(data.parent_config)
				? { parentId: checkpointIdOf(data.parent_config) }
				: {}),
			step,
			createdAt: this.now(),
		});
	}

	private takeTask(namespace: string, data: Payload) {
		const taskId = String(data.id ?? "");
		if ("result" in data || "error" in data) {
			const failed = data.error ? errorText(data.error) : undefined;
			this.state.taskEnded(namespace, data, failed);
			this.records.tasks.end(this.run, taskId, {
				endedAt: this.now(),
				...(failed ? { error: failed } : {}),
			});
			if (failed && this.error === undefined) this.error = failed;
			return;
		}
		this.state.taskStarted(namespace, data);
		this.records.tasks.add(this.run, {
			namespace,
			node: String(data.name ?? "?"),
			taskId,
			step: this.state.nextStepOf(namespace),
			startedAt: this.now(),
		});
	}
}

function errorText(data: unknown): string {
	if (typeof data === "string") return data;
	if (isPayload(data))
		return (
			[data.error, data.message].filter(Boolean).join(": ") ||
			JSON.stringify(data)
		);
	return JSON.stringify(data);
}

/** The mark a run's end sets on its graph (D28): interrupted, down on an error, cleared on success. */
function endingMark(
	status: RunStatus,
	whatRemains: () => GraphMark | null,
): GraphMark | null {
	switch (status) {
		case "error":
		case "timeout":
			return "down";
		case "interrupted":
			return "interrupted";
		case "running":
		case "pending":
			return "running";
		case "success":
		case "unknown":
		case "cut":
			return whatRemains();
	}
}

type RunEnding = {
	status: RunStatus;
	threadStatus: string;
	text: string;
};

/** What the thread says once the run's stream ended: interrupted (read from the thread, #1128), failed, or done. */
export async function runEndingOf(
	server: ServerConnection,
	run: FollowedRun,
	streamError: string | undefined,
): Promise<
	RunEnding & {
		interrupt?: { kind: "static" | "dynamic"; node: string; payload?: unknown };
	}
> {
	const [thread, threadState] = await Promise.all([
		Threads.get(server, run.threadId),
		Threads.state(server, run.threadId),
	]);
	const pending = pendingInterruptOf(thread, threadState);
	const address = `${run.graphId}/${run.name}`;
	if (thread.status === "busy")
		return {
			status: "running",
			threadStatus: thread.status,
			text: `run ${address} still running`,
		};
	if (streamError !== undefined || thread.status === "error")
		return {
			status: "error",
			threadStatus: thread.status,
			text: `run ${address} failed: ${streamError ?? "the thread is in error"}`,
		};
	// run-node#1247: our own stop after the node is the run's end, not a wait: success, the thread idle in the records
	if (pending?.kind === "static" && run.startedAtNode)
		return {
			status: "success",
			threadStatus: "idle",
			text: `run ${address} stopped after ${run.startedAtNode}`,
		};
	if (pending)
		return {
			status: "interrupted",
			threadStatus: thread.status,
			text: `run ${address} ${interruptWords(pending)}`,
			interrupt: {
				kind: pending.kind,
				node: pending.node,
				...(payloadOf(pending) === undefined
					? {}
					: { payload: payloadOf(pending) }),
			},
		};
	return {
		status: "success",
		threadStatus: thread.status,
		text: `run ${address} succeeded`,
	};
}

function goneEnding(run: FollowedRun): RunEnding & { interrupt?: undefined } {
	return {
		status: "success",
		threadStatus: "gone",
		text: `run ${run.graphId}/${run.name} ${THREAD_GONE_WORDS}`,
	};
}

/**
 * Whether a part was received live or replayed (calls#D3, G2-D17, T14): a join by `Last-Event-ID` first sends what
 * the run emitted while the bench was not reading, all at once; those parts were not seen live and carry no time.
 * The replay ends at the first part that arrives `REPLAY_GAP_MS` or more after the one before (or after the join
 * opened): from there on the run is followed live.
 */
class ReplayWindow {
	private replaying: boolean;
	private lastAtMs: number;

	constructor(
		opensOnReplay: boolean,
		private readonly nowMs: () => number,
	) {
		this.replaying = opensOnReplay;
		this.lastAtMs = nowMs();
	}

	/** The part's arrival time when it was received live; null when it was replayed. */
	arrivedAtMs(): number | null {
		const atMs = this.nowMs();
		if (this.replaying && atMs - this.lastAtMs >= REPLAY_GAP_MS)
			this.replaying = false;
		this.lastAtMs = atMs;
		return this.replaying ? null : atMs;
	}
}

/** The runs the instance follows, with the parts each has sent: a wait's 3 against 4 (D20). */
export class FollowedRuns {
	private readonly partsByRun = new Map<string, number>();
	/** The runs read now, by `graph/name`: what a recording's stop cuts (recording#D4). */
	private readonly reading = new Map<string, FollowedRun>();
	/** The runs a recording's stop cut: their streams are left, their end never written. */
	private readonly cutRuns = new Set<string>();

	constructor(
		private readonly records: Records,
		private readonly now: () => Date,
	) {}

	partsOf(run: { graphId: string; name: string }): number {
		return this.partsByRun.get(`${run.graphId}/${run.name}`) ?? 0;
	}

	/** Reads the stream to its end, then rejoins it by its last event id while it drops, then writes the run's ending. */
	async follow(
		server: ServerConnection,
		run: FollowedRun,
		firstStream: AsyncIterable<StreamPart>,
		/** The first stream is itself a join after the instance restarted (R23): it opens on a replay. */
		firstIsRejoin = false,
	): Promise<void> {
		const key = `${run.graphId}/${run.name}`;
		const reading = new StreamReading(this.records, run, () =>
			this.now().toISOString(),
		);
		// calls#D9: the bench's own runs carry `events`; an outside run's calls are read from its state at its end
		const calls = run.byBench
			? Calls.follow({ records: this.records }, run)
			: undefined;
		let stream: AsyncIterable<StreamPart> = firstStream;
		this.reading.set(key, run);
		try {
			for (let rejoins = 0; ; rejoins++) {
				const replay = new ReplayWindow(firstIsRejoin || rejoins > 0, () =>
					this.now().getTime(),
				);
				try {
					for await (const part of stream) {
						// recording#D4: a stop cuts the run; nothing after it is kept, the stream is left (the run goes on)
						if (this.cutRuns.has(key)) break;
						this.partsByRun.set(key, (this.partsByRun.get(key) ?? 0) + 1);
						reading.take(part);
						calls?.part(part, replay.arrivedAtMs());
					}
				} catch {
					// the stream dropped: its end is read from the thread below, else it is joined again
				}
				if (this.cutRuns.has(key)) return;
				if (await this.end(server, run, reading.error)) return;
				if (rejoins >= REJOINS_MOST) return; // still running as far as the records know; rejoined at the next start
				await Bun.sleep(REJOIN_PAUSE_MS);
				if (this.cutRuns.has(key)) return;
				const lastEventId = this.records.runs.get(run)?.lastEventId;
				stream = RunStream.join(server, run.threadId, run.runId, {
					...(lastEventId ? { lastEventId } : {}),
				});
			}
		} finally {
			this.reading.delete(key);
		}
	}

	/**
	 * A recording's stop (recording#D4): every run of it still recorded running is cut, its status `cut`, its stream
	 * left; the run itself goes on on its server, nothing after the stop is kept. Returns how many were cut.
	 */
	cutRecording(recording: number): number {
		let cut = 0;
		for (const run of this.records.runs.list({ recording, limit: 10_000 })) {
			if (run.status !== "running" && run.status !== "pending") continue;
			const key = `${run.graphId}/${run.name}`;
			this.cutRuns.add(key);
			const followed = this.reading.get(key) ?? { ...run };
			this.records.runs.update(run, {
				status: "cut",
				endedAt: this.now().toISOString(),
			});
			Calls.follow({ records: this.records }, followed).end({ status: "cut" });
			this.records.activity.add({
				kind: "event",
				act: true,
				graphId: run.graphId,
				run: run.name,
				text: `run ${run.graphId}/${run.name} cut by stop (the run goes on, it is not kept)`,
				mark: graphMarkNow(this.records, run),
			});
			cut++;
		}
		return cut;
	}

	/**
	 * When the run ended, so its duration is the server's (T20, V4-18; T26, V3-15): the bench's start plus the server's
	 * own `created_at` → `updated_at`, never negative, both read on the server's clock; its `updated_at` alone when it
	 * gives no start and it is not before the bench's start; the bench's time only when the server gives neither.
	 */
	private async endedAtOf(
		server: ServerConnection,
		run: FollowedRun,
	): Promise<string> {
		const held = await ServerRuns.get(server, run.threadId, run.runId).catch(
			() => undefined,
		);
		const startedAt = this.records.runs.get(run)?.startedAt;
		const tookMs = serverDurationMs(held);
		if (tookMs !== undefined && startedAt)
			return new Date(Date.parse(startedAt) + tookMs).toISOString();
		const at = held?.updated_at ? Date.parse(held.updated_at) : Number.NaN;
		return Number.isNaN(at) || !startedAt || at < Date.parse(startedAt)
			? this.now().toISOString()
			: new Date(at).toISOString();
	}

	/**
	 * A run recorded running whose end the instance cannot read (it stopped while the run ran; the server is gone or
	 * does not know the run): settled once as `unknown`, so it never reads running and stopped by turns.
	 */
	leaveUnknown(run: FollowedRun): void {
		this.records.runs.update(run, {
			status: "unknown",
			threadStatus: "unknown",
			endedAt: this.now().toISOString(),
		});
		Calls.follow({ records: this.records }, run).end({ status: "unknown" });
		this.records.activity.add({
			kind: "event",
			act: false,
			graphId: run.graphId,
			run: run.name,
			text: `run ${run.graphId}/${run.name} unknown (instance stopped while running)`,
			mark: endingMark("unknown", () => graphMarkNow(this.records, run)),
		});
	}

	/** Writes the run's end when its thread says it ended (R14); false while the thread is busy or can't be read. */
	async end(
		server: ServerConnection,
		run: FollowedRun,
		streamError?: string,
	): Promise<boolean> {
		const ending = await runEndingOf(server, run, streamError).catch(
			(error: unknown) =>
				// D19 (v1-F18, v3-F10): a thread the server no longer has (a stateless run, a restart); kept as far as seen
				error instanceof ServerRefused && error.status === 404
					? goneEnding(run)
					: undefined,
		);
		if (!ending || ending.status === "running") return false;
		// graph-bench-state#D1: the thread's history, read whole, fills what the stream did not give (its last nodes,
		// its final values), BEFORE the run reads ended: a wait returns on the status, so a run that answers "success"
		// is already whole in the records (#fix-run-complete)
		await captureThreadHistory(this.records, server, run, () =>
			this.now().toISOString(),
		).catch(() => undefined);
		this.records.runs.update(run, {
			status: ending.status,
			threadStatus: ending.threadStatus,
			endedAt: await this.endedAtOf(server, run),
			...(ending.interrupt ? { interrupt: ending.interrupt } : {}),
			...(ending.status === "error" && streamError
				? { error: streamError }
				: {}),
		});
		// calls#D17: what still answers when the run ended fails, with the run's error when it failed
		Calls.follow({ records: this.records }, run).end({
			status: ending.status,
			...(streamError ? { error: streamError } : {}),
		});
		this.records.activity.add({
			kind: "event",
			act: run.byBench,
			graphId: run.graphId,
			run: run.name,
			text: ending.text,
			mark: endingMark(ending.status, () => graphMarkNow(this.records, run)),
		});
		return true;
	}
}

/**
 * The graph's strongest mark once a run left it (R22, D4, D28): its server down, another thread interrupted,
 * another run running, else cleared.
 */
export function graphMarkNow(
	records: Records,
	leaving: { graphId: string; name: string; threadId?: string },
): GraphMark | null {
	const state = records.graphs.get(leaving.graphId)?.state;
	if (
		state === "cant-reach" ||
		state === "unhealthy" ||
		state === "needs-credentials"
	)
		return "down";
	const others = records.runs
		.list({ graphId: leaving.graphId, limit: RUNS_SCAN_MAX })
		.filter((run) => run.name !== leaving.name)
		// A run on the same thread is this one's past: a resume ends that thread's interrupt (v4-F14).
		.filter(
			(run) =>
				leaving.threadId === undefined || run.threadId !== leaving.threadId,
		);
	if (others.some((run) => run.threadStatus === "interrupted"))
		return "interrupted";
	if (
		others.some((run) => run.status === "running" || run.status === "pending")
	)
		return "running";
	// D4, D28 (v4-F4): the attach's `new` comes back once a stronger mark ends; the page clears it when the graph is shown
	if (wasMarkedNew(records, leaving.graphId)) return "new";
	return null;
}

/**
 * The graph's mark as a run of it starts (v4-F14): a row's mark is the graph's whole mark, which the page shows as it
 * comes, so a start keeps a stronger mark another thread holds (down, interrupted) and is `running` otherwise.
 */
export function graphMarkWithRunning(
	records: Records,
	starting: { graphId: string; name: string; threadId?: string },
): GraphMark {
	const now = graphMarkNow(records, starting);
	return now === "down" || now === "interrupted" ? now : "running";
}

/** Whether an attach row marked the graph `new` (whether the person opened it since is the page's to say). */
function wasMarkedNew(records: Records, graphId: string): boolean {
	return records.activity
		.tail(ACTIVITY_LOOKBACK)
		.some((row) => row.graphId === graphId && row.mark === "new");
}

/** The server's own run duration, `created_at` → `updated_at`, never negative; undefined when it gives either not. */
function serverDurationMs(
	run: { created_at?: string; updated_at?: string } | undefined,
): number | undefined {
	const from = run?.created_at ? Date.parse(run.created_at) : Number.NaN;
	const to = run?.updated_at ? Date.parse(run.updated_at) : Number.NaN;
	if (Number.isNaN(from) || Number.isNaN(to)) return undefined;
	return Math.max(0, to - from);
}
