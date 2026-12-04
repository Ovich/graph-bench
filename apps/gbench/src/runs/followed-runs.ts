// The instance follows every run it knows that still runs (D2, D17, D18, D19): its stream's parts into the records,
// and at its end what the thread says (status, interrupt), so a verb only reads the records and waits.
import type { GraphMark, RunStatus } from "@graph-bench/contracts";
import {
	pendingInterruptOf,
	RunStream,
	type ServerConnection,
	type StreamPart,
	Threads,
} from "@graph-bench/langgraph";
import type { Records } from "../records";
import { REJOIN_PAUSE_MS, REJOINS_MOST } from "./consts";

export interface FollowedRun {
	graphId: string;
	name: string;
	threadId: string;
	runId: string;
	/** The bench's own run: its Activity rows are acts the page follows (D28). */
	byBench: boolean;
}

type Payload = Record<string, unknown>;

const isPayload = (data: unknown): data is Payload =>
	typeof data === "object" && data !== null && !Array.isArray(data);

/** What a stream's `tasks` and `checkpoints` parts carry, per namespace. */
class StreamReading {
	error: string | undefined;
	private readonly stepByNamespace = new Map<string, number>();

	constructor(
		private readonly records: Records,
		private readonly run: FollowedRun,
		private readonly now: () => string,
	) {}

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
		this.stepByNamespace.set(namespace, step);
		this.records.checkpoints.add(this.run, {
			namespace,
			checkpointId: checkpointIdOf(data.config) ?? `${namespace}#${step}`,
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
			this.records.tasks.end(this.run, taskId, {
				endedAt: this.now(),
				...(failed ? { error: failed } : {}),
			});
			if (failed && this.error === undefined) this.error = failed;
			return;
		}
		this.records.tasks.add(this.run, {
			namespace,
			node: String(data.name ?? "?"),
			taskId,
			step: (this.stepByNamespace.get(namespace) ?? -1) + 1,
			startedAt: this.now(),
		});
	}
}

function checkpointIdOf(config: unknown): string | undefined {
	if (!isPayload(config) || !isPayload(config.configurable)) return undefined;
	const id = config.configurable.checkpoint_id;
	return typeof id === "string" ? id : undefined;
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
const endingMark: Record<RunStatus, GraphMark | null> = {
	success: null,
	error: "down",
	timeout: "down",
	interrupted: "interrupted",
	running: "running",
	pending: "running",
};

export type RunEnding = {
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
	if (streamError !== undefined || thread.status === "error")
		return {
			status: "error",
			threadStatus: thread.status,
			text: `run ${address} failed: ${streamError ?? "the thread is in error"}`,
		};
	if (pending)
		return {
			status: "interrupted",
			threadStatus: thread.status,
			text: `run ${address} interrupted at ${pending.node}`,
			interrupt: {
				kind: pending.kind,
				node: pending.node,
				...(pending.kind === "dynamic" ? { payload: pending.value } : {}),
			},
		};
	return {
		status: "success",
		threadStatus: thread.status,
		text: `run ${address} succeeded`,
	};
}

/** The runs the instance follows, with the parts each has sent: a wait's 3 against 4 (D20). */
export class FollowedRuns {
	private readonly partsByRun = new Map<string, number>();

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
	): Promise<void> {
		const key = `${run.graphId}/${run.name}`;
		const reading = new StreamReading(this.records, run, () =>
			this.now().toISOString(),
		);
		let stream: AsyncIterable<StreamPart> | undefined = firstStream;
		for (let rejoins = 0; stream && rejoins <= REJOINS_MOST; rejoins++) {
			try {
				for await (const part of stream) {
					this.partsByRun.set(key, (this.partsByRun.get(key) ?? 0) + 1);
					reading.take(part);
				}
				stream = undefined;
			} catch {
				await Bun.sleep(REJOIN_PAUSE_MS);
				const lastEventId = this.records.runs.get(run)?.lastEventId;
				stream = RunStream.join(server, run.threadId, run.runId, {
					...(lastEventId ? { lastEventId } : {}),
				});
			}
		}
		await this.end(server, run, reading.error);
	}

	async end(server: ServerConnection, run: FollowedRun, streamError?: string) {
		const ending = await runEndingOf(server, run, streamError).catch(
			() => undefined,
		);
		if (!ending) return;
		this.records.runs.update(run, {
			status: ending.status,
			threadStatus: ending.threadStatus,
			endedAt: this.now().toISOString(),
			...(ending.interrupt ? { interrupt: ending.interrupt } : {}),
			...(ending.status === "error" && streamError
				? { error: streamError }
				: {}),
		});
		this.records.activity.add({
			kind: "event",
			act: run.byBench,
			graphId: run.graphId,
			run: run.name,
			text: ending.text,
			mark: endingMark[ending.status],
		});
	}
}
