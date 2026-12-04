// The runs of one instance (plan §3 runs): start, resume and wait on the bench's runs, observe the others (D19),
// rejoin at start the ones recorded running (D17). Writes the records; the verbs render.
import type { RunStatus } from "@graph-bench/contracts";
import {
	type PendingInterrupt,
	pendingInterruptOf,
	type Run,
	RunStream,
	resumeStartOf,
	type ServerConnection,
	Runs as ServerRuns,
	type StreamPart,
	Threads,
} from "@graph-bench/langgraph";
import { type AttachedServers, Discovery } from "../discovery";
import type { InstanceContext } from "../instance/verb-routes";
import type { Records } from "../records";
import {
	BENCH_STARTER,
	BENCH_STREAM_MODES,
	HISTORY_STATES_MAX,
	OUTSIDE_THREADS_PER_TICK,
	RUNS_SCAN_MAX,
} from "./consts";
import { type FollowedRun, FollowedRuns } from "./followed-runs";
import { nextRunName } from "./run-names";
import { startedByOf } from "./run-starters";
import { type WaitOutcome, waitForRun } from "./run-waiting";

export interface StartedRun {
	graphId: string;
	name: string;
	threadId: string;
}

const terminal: RunStatus[] = ["success", "error", "interrupted", "timeout"];

function commitOf(folder: string): string {
	const git = Bun.spawnSync(["git", "rev-parse", "HEAD"], {
		cwd: folder,
		stderr: "ignore",
	});
	return git.exitCode === 0
		? git.stdout.toString().trim()
		: "not a git repository";
}

export class InstanceRuns {
	readonly followed: FollowedRuns;
	readonly discovery: AttachedServers;
	private readonly observedSince = new Map<string, string>();
	private readonly knownRunIds = new Set<string>();

	constructor(
		readonly records: Records,
		private readonly context: InstanceContext,
	) {
		this.followed = new FollowedRuns(records, context.clock);
		this.discovery = Discovery.open(records, context);
		for (const run of records.runs.list({ limit: RUNS_SCAN_MAX }))
			this.knownRunIds.add(run.runId);
	}

	connectionOf(graphId: string): ServerConnection | undefined {
		return Discovery.connection(this.discovery, graphId);
	}

	unreachable(graphId: string): boolean {
		const state = this.discovery.graphRow(graphId)?.state;
		return state === "cant-reach" || state === "gone";
	}

	namesOf(graphId: string): string[] {
		return this.records.runs
			.list({ graphId, limit: RUNS_SCAN_MAX })
			.map((run) => run.name);
	}

	/** Reads the stream up to its `metadata` part (the run's id), records the run, follows the rest in the background. */
	private async startFollowing(
		server: ServerConnection,
		run: Omit<FollowedRun, "runId" | "byBench">,
		stream: AsyncIterable<StreamPart>,
		recorded: { input: unknown; label?: string },
	): Promise<void> {
		const iterator = stream[Symbol.asyncIterator]();
		const first = await iterator.next();
		const metadata = first.done
			? undefined
			: (first.value.data as { run_id?: string });
		const runId = metadata?.run_id ?? "";
		this.knownRunIds.add(runId);
		this.records.runs.create({
			graphId: run.graphId,
			name: run.name,
			threadId: run.threadId,
			runId,
			startedBy: BENCH_STARTER,
			byBench: true,
			...(recorded.label ? { label: recorded.label } : {}),
			input: recorded.input,
			worktree: this.context.folder,
			commit: commitOf(this.context.folder),
			status: "running",
		});
		this.records.activity.add({
			kind: "event",
			act: true,
			graphId: run.graphId,
			run: run.name,
			text: `run ${run.graphId}/${run.name} started`,
			mark: "running",
		});
		const rest: AsyncIterable<StreamPart> = {
			[Symbol.asyncIterator]: () => iterator,
		};
		void this.followed.follow(server, { ...run, runId, byBench: true }, rest);
	}

	private metadataOf(name: string): Record<string, unknown> {
		return {
			started_by: BENCH_STARTER,
			gbench_run: name,
			gbench_folder: this.records.project.id,
		};
	}

	async start(
		graphId: string,
		input: unknown,
		opts: {
			label?: string;
			interruptBefore?: string[];
			interruptAfter?: string[];
		},
	): Promise<StartedRun> {
		const server = this.connectionOf(graphId);
		if (!server) throw new Error(`${graphId} is not attached`);
		const thread = await Threads.create(server);
		const name = opts.label ?? nextRunName(this.namesOf(graphId));
		const stream = RunStream.start(server, thread.thread_id, {
			assistantId: graphId,
			input,
			streamMode: [...BENCH_STREAM_MODES],
			streamSubgraphs: true,
			streamResumable: true,
			metadata: this.metadataOf(name),
			...(opts.interruptBefore
				? { interruptBefore: opts.interruptBefore }
				: {}),
			...(opts.interruptAfter ? { interruptAfter: opts.interruptAfter } : {}),
		});
		await this.startFollowing(
			server,
			{ graphId, name, threadId: thread.thread_id },
			stream,
			{
				input,
				...(opts.label ? { label: opts.label } : {}),
			},
		);
		return { graphId, name, threadId: thread.thread_id };
	}

	async pendingInterrupt(
		graphId: string,
		threadId: string,
	): Promise<PendingInterrupt | undefined> {
		const server = this.connectionOf(graphId);
		if (!server) return undefined;
		const [thread, state] = await Promise.all([
			Threads.get(server, threadId),
			Threads.state(server, threadId),
		]);
		return pendingInterruptOf(thread, state);
	}

	/** A new run on the thread, with no interrupt_before/after (D21). */
	async resume(
		graphId: string,
		threadId: string,
		interrupt: PendingInterrupt,
		value: unknown,
	): Promise<StartedRun> {
		const server = this.connectionOf(graphId);
		if (!server) throw new Error(`${graphId} is not attached`);
		const name = nextRunName(this.namesOf(graphId));
		const resumeStart = resumeStartOf(interrupt, value);
		const stream = RunStream.start(server, threadId, {
			assistantId: graphId,
			...resumeStart,
			streamMode: [...BENCH_STREAM_MODES],
			streamSubgraphs: true,
			streamResumable: true,
			metadata: this.metadataOf(name),
		});
		await this.startFollowing(server, { graphId, name, threadId }, stream, {
			input: "command" in resumeStart ? resumeStart.command : null,
		});
		// the earlier runs on this thread are no longer waiting (the interrupted mark clears, D21)
		for (const earlier of this.records.runs.list({
			graphId,
			limit: RUNS_SCAN_MAX,
		}))
			if (
				earlier.threadId === threadId &&
				earlier.threadStatus === "interrupted" &&
				earlier.name !== name
			)
				this.records.runs.update(earlier, { threadStatus: "resumed" });
		return { graphId, name, threadId };
	}

	wait(
		run: { graphId: string; name: string },
		forMs: number,
	): Promise<WaitOutcome> {
		return waitForRun(
			{
				status: () => this.records.runs.get(run)?.status,
				parts: () => this.followed.partsOf(run),
				unreachable: () => this.unreachable(run.graphId),
			},
			forMs,
		);
	}

	/** At the instance's start: every run recorded running is joined again by its last event id (D17). */
	rejoinRunning(): void {
		for (const run of this.records.runs.list({ limit: RUNS_SCAN_MAX })) {
			if (terminal.includes(run.status)) continue;
			const server = this.connectionOf(run.graphId);
			if (!server) continue;
			const stream = RunStream.join(server, run.threadId, run.runId, {
				...(run.lastEventId ? { lastEventId: run.lastEventId } : {}),
			});
			void this.followed.follow(
				server,
				{ ...run, byBench: run.byBench },
				stream,
			);
		}
	}

	/** One tick for one server that is up (D19): runs on its attached graphs that no one here started are recorded. */
	async observe(url: string): Promise<void> {
		const server = this.discovery.connectionTo(url);
		const nowIso = this.context.clock().toISOString();
		const since = this.observedSince.get(url);
		this.observedSince.set(url, nowIso);
		if (since === undefined) return; // runs that ended before this watch began are not imported
		const threads = await Threads.search(server, {
			limit: OUTSIDE_THREADS_PER_TICK,
			sortBy: "updated_at",
		});
		for (const thread of threads) {
			if (Date.parse(thread.updated_at) < Date.parse(since)) continue;
			const runs = await ServerRuns.list(server, thread.thread_id);
			for (const run of runs.slice().reverse())
				await this.observeRun(server, url, thread.metadata, run, since);
		}
	}

	private async observeRun(
		server: ServerConnection,
		url: string,
		threadMetadata: Record<string, unknown>,
		run: Run,
		since: string,
	) {
		if (this.knownRunIds.has(run.run_id)) return;
		if (Date.parse(run.created_at) < Date.parse(since)) return;
		const metadata = run.metadata ?? {};
		if (metadata.gbench_folder === this.records.project.id) return;
		const graphId =
			this.discovery.graphOfAssistant(run.assistant_id) ??
			(typeof threadMetadata.graph_id === "string"
				? threadMetadata.graph_id
				: undefined);
		if (!graphId || this.discovery.graphRow(graphId)?.url !== url) return;
		this.knownRunIds.add(run.run_id);
		const name = nextRunName(this.namesOf(graphId));
		const startedBy = startedByOf(run);
		const ended = terminal.includes(run.status as RunStatus);
		this.records.runs.create({
			graphId,
			name,
			threadId: run.thread_id,
			runId: run.run_id,
			startedBy,
			byBench: false,
			input: (run.kwargs as { input?: unknown } | undefined)?.input,
			worktree: "",
			commit: "",
			status: ended ? (run.status as RunStatus) : "running",
		});
		this.records.activity.add({
			kind: "event",
			act: false,
			graphId,
			run: name,
			text: `outside run ${graphId}/${name} started by ${startedBy}`,
			...(ended ? {} : { mark: "running" as const }),
		});
		const followed: FollowedRun = {
			graphId,
			name,
			threadId: run.thread_id,
			runId: run.run_id,
			byBench: false,
		};
		const finish = async () => {
			await this.followed.end(server, followed);
			await this.recordHistory(server, followed);
		};
		if (ended) {
			await finish();
			return;
		}
		const stream = RunStream.join(server, run.thread_id, run.run_id);
		void this.followed
			.follow(server, followed, stream)
			.then(() => this.recordHistory(server, followed));
	}

	/** An outside run's root nodes, read from the thread's history at its end (D19). */
	private async recordHistory(server: ServerConnection, run: FollowedRun) {
		const history = await Threads.history(server, run.threadId, {
			limit: HISTORY_STATES_MAX,
		}).catch(() => []);
		for (const state of history.slice().reverse()) {
			const step =
				typeof state.metadata?.step === "number" ? state.metadata.step : 0;
			// each checkpoint names the nodes that ran next from it; a finished one lists no tasks (Python)
			for (const node of state.next)
				if (node !== "__start__")
					this.records.tasks.add(run, {
						namespace: "",
						node,
						taskId: `${state.checkpoint.checkpoint_id}:${node}`,
						step: step + 1,
						startedAt: state.created_at ?? this.context.clock().toISOString(),
					});
		}
	}
}

const runsByRecords = new WeakMap<Records, InstanceRuns>();

export function instanceRunsOf(context: InstanceContext): InstanceRuns {
	const known = runsByRecords.get(context.records);
	if (known) return known;
	const opened = new InstanceRuns(context.records, context);
	runsByRecords.set(context.records, opened);
	return opened;
}
