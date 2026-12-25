// The runs of one folder (plan §3 runs): start, resume and wait on the bench's runs, observe the others (D19),
// rejoin at start the ones recorded running (D17). Writes the records; the verbs render.

import { EXIT, type RunStatus } from "@graph-bench/contracts";
import {
	type PendingInterrupt,
	pendingInterruptOf,
	type Run,
	RunStream,
	resumeStartOf,
	type ServerConnection,
	Runs as ServerRuns,
	type StreamPart,
	type Thread,
	Threads,
} from "@graph-bench/langgraph";
import { Calls } from "../calls";
import { countUnkeptRun, streamDollars } from "../cost";
import { type AttachedGraphs, Discovery } from "../discovery";
import { branchOf } from "../lib/repository";
import type { VerbContext } from "../lib/verb-handler";
import {
	graphMarkNow,
	isHookRun,
	type Records,
	Records as RecordsOf,
} from "../records";
import { type NodeStart, seededThreadOf } from "./node-seed";
import {
	commitNowOf,
	commitOfSoon,
	labelsOfThread,
	nodeRunStartOf,
} from "./run-labels";
import { RunStartFailed } from "./run-start-failed";

export { RunStartFailed };

type InstanceContext = VerbContext<Records>;

import {
	BENCH_STARTER,
	BENCH_STREAM_MODES,
	HISTORY_STATES_MAX,
	MOVED_THREADS_PAGE,
	OBSERVED_SINCE_KEY,
	RUN_FACTS_LIMIT_MS,
	RUN_START_LIMIT_MS,
	RUNS_SCAN_MAX,
} from "./consts";
import {
	type FollowedRun,
	FollowedRuns,
	graphMarkWithRunning,
} from "./followed-runs";
import { nextRunName } from "./run-names";
import { startedByOf } from "./run-starters";
import { type WaitOutcome, waitForRun } from "./run-waiting";
import { nodesRanInHistory } from "./state-capture";

export interface StartedRun {
	graphId: string;
	name: string;
	threadId: string;
	/** False when the bench does not record (recording#D3): the run went to its server, nothing of it is kept. */
	recorded: boolean;
	/** Recording off (T93): settles once what the run cost is counted, at its end. */
	costCounted?: Promise<void>;
	/** run-node#1247: the node the thread was written "as" before a `run --node`. */
	seededAs?: string;
}

const terminal: RunStatus[] = [
	"success",
	"error",
	"interrupted",
	"timeout",
	"unknown",
	"cut",
];

/** The runs of one folder's records: the bench's own, followed, and the others' observed (plan §3 runs). */
export class FolderRuns {
	readonly followed: FollowedRuns;
	readonly discovery: AttachedGraphs;
	private readonly knownRunIds = new Set<string>();

	constructor(
		readonly records: Records,
		private readonly context: InstanceContext,
		rejoin?: ConstructorParameters<typeof FollowedRuns>[2],
	) {
		this.followed = new FollowedRuns(records, context.clock, rejoin);
		this.discovery = Discovery.open(records, context);
		for (const run of records.runs.list({ limit: RUNS_SCAN_MAX }))
			this.knownRunIds.add(run.runId);
	}

	connectionOf(graphId: string): ServerConnection | undefined {
		return this.discovery.connectionOf(graphId);
	}

	unreachable(graphId: string): boolean {
		const state = this.discovery.graphRow(graphId)?.state;
		return state === "cant-reach" || state === "gone";
	}

	/** The graph's next `r<n>`, given once in the project: two checkouts' runs, or a bench run and an observed one, never share it. */
	newRunName(graphId: string): string {
		const givenNames = givenNamesOf(this.records);
		const given = givenNames.get(graphId) ?? new Set<string>();
		const name = nextRunName([...this.namesOf(graphId), ...given]);
		given.add(name);
		givenNames.set(graphId, given);
		return name;
	}

	namesOf(graphId: string): string[] {
		return this.records.runs
			.list({ graphId, limit: RUNS_SCAN_MAX })
			.map((run) => run.name);
	}

	/**
	 * Reads the stream up to its `metadata` part (the run's id), records the run, follows the rest in the background.
	 * While the bench does not record (recording#D3), nothing of it is kept but what it costs: `costCounted`, settled once
	 * it is counted.
	 */
	private async startFollowing(
		server: ServerConnection,
		run: Omit<FollowedRun, "runId" | "byBench">,
		stream: AsyncIterable<StreamPart>,
		recorded: {
			input: unknown;
			label?: string;
			startedAtNode?: string;
			/** grades#1252: the case the run ran. */
			caseName?: string;
			/** run-config#1254: the run's `configurable`. */
			config?: Record<string, unknown>;
		},
	): Promise<{ costCounted?: Promise<void> }> {
		const iterator = stream[Symbol.asyncIterator]();
		const askedAt = this.context.clock().getTime();
		// read while the server answers, so the instance is never held by it (T38)
		const commit = commitOfSoon(this.context.folder);
		const first = await Promise.race([
			iterator.next(),
			Bun.sleep(RUN_START_LIMIT_MS).then(() => "silent" as const),
		]);
		// a server that names its run in its headers (`Content-Location`) answers at once, its run queued or not
		if (first === "silent") {
			void iterator.return?.();
			throw new RunStartFailed(
				`the server sent nothing in ${RUN_START_LIMIT_MS / 1000} s, not even the run's id; if it took the run later, it is recorded then`,
				EXIT.serverUnreachable,
			);
		}
		const metadata = first.done
			? undefined
			: (first.value.data as { run_id?: string });
		const runId = metadata?.run_id;
		if (!runId)
			throw new RunStartFailed("the server's stream named no run", EXIT.failed);
		this.knownRunIds.add(runId);
		if (this.records.recordings.current() === undefined) {
			return { costCounted: this.countUnkept(run.graphId, iterator) };
		}
		const answeredAt = this.context.clock().getTime();
		const createdAt = await createdAtOf(server, run.threadId, runId);
		this.records.runs.create({
			// between the asking and the answer, where the two clocks differ: its parts are timed by the bench's
			startedAt: new Date(
				Math.min(Math.max(createdAt ?? answeredAt, askedAt), answeredAt),
			).toISOString(),
			graphId: run.graphId,
			name: run.name,
			threadId: run.threadId,
			runId,
			startedBy: BENCH_STARTER,
			byBench: true,
			...(recorded.label ? { label: recorded.label } : {}),
			input: recorded.input,
			...(recorded.startedAtNode
				? { startedAtNode: recorded.startedAtNode }
				: {}),
			worktree: this.context.folder,
			commit: await commit,
			branch: branchOf(this.context.folder),
			status: "running",
			...(recorded.caseName ? { caseName: recorded.caseName } : {}),
			...(recorded.config ? { config: recorded.config } : {}),
		});
		this.records.activity.add({
			kind: "event",
			act: true,
			graphId: run.graphId,
			run: run.name,
			text: `run ${run.graphId}/${run.name} started`,
			mark: graphMarkWithRunning(this.records, run),
		});
		const rest: AsyncIterable<StreamPart> = {
			[Symbol.asyncIterator]: () => iterator,
		};
		void this.followed.follow(
			server,
			{
				...run,
				runId,
				byBench: true,
				...(recorded.startedAtNode
					? { startedAtNode: recorded.startedAtNode }
					: {}),
			},
			rest,
		);
		return {};
	}

	/** A run with recording off is paid all the same: its stream is read to its end for what it costs, and nothing else. */
	private countUnkept(
		graphId: string,
		iterator: AsyncIterator<StreamPart>,
	): Promise<void> {
		const counted = streamDollars(this.records, {
			[Symbol.asyncIterator]: () => iterator,
		}).then((dollars) => countUnkeptRun(this.records, graphId, dollars));
		this.context.holdFor?.(counted);
		return counted;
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
			/** graph-bench-state#D10: a new run on this thread, none created. */
			threadId?: string;
			/** run-node#1247: `input` is the node's own input, sent as `Send(node, input)`; not recorded. */
			node?: NodeStart;
			/** grades#1252: the case the run runs. */
			caseName?: string;
			/** run-config#1254: the run's `configurable`, sent as its config and recorded. */
			config?: Record<string, unknown>;
		},
	): Promise<StartedRun> {
		const server = this.connectionOf(graphId);
		if (!server) throw new Error(`${graphId} is not attached`);
		const seeded = opts.node
			? await seededThreadOf(server, graphId, opts.node)
			: undefined;
		const thread = seeded
			? { thread_id: seeded.threadId }
			: opts.threadId
				? { thread_id: opts.threadId }
				: await Threads.create(server);
		const name = opts.label ?? this.newRunName(graphId);
		const node = opts.node;
		const stream = RunStream.start(server, thread.thread_id, {
			assistantId: graphId,
			...(node
				? { command: { goto: { node: node.name, input: input ?? {} } } }
				: { input }),
			...(node && !node.continue ? { interruptAfter: [node.name] } : {}),
			streamMode: [...BENCH_STREAM_MODES],
			streamSubgraphs: true,
			streamResumable: true,
			metadata: this.metadataOf(name),
			...(opts.interruptBefore
				? { interruptBefore: opts.interruptBefore }
				: {}),
			...(opts.interruptAfter ? { interruptAfter: opts.interruptAfter } : {}),
			...(opts.config ? { config: { configurable: opts.config } } : {}),
		});
		const { costCounted } = await this.startFollowing(
			server,
			{ graphId, name, threadId: thread.thread_id },
			stream,
			{
				// run-node#1247: a node's input is no graph input; @last and @example skip it, as a resume's
				input: node ? undefined : input,
				...(opts.label ? { label: opts.label } : {}),
				...(node ? { startedAtNode: node.name } : {}),
				...(opts.caseName ? { caseName: opts.caseName } : {}),
				...(opts.config ? { config: opts.config } : {}),
			},
		);
		return {
			graphId,
			name,
			threadId: thread.thread_id,
			recorded: !costCounted,
			...(costCounted ? { costCounted } : {}),
			...(seeded ? { seededAs: seeded.asNode } : {}),
		};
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
		return pendingInterruptOf(
			thread,
			state,
			nodeRunStartOf(this.records, graphId, threadId),
		);
	}

	/** A new run on the thread, with no interrupt_before/after (D21). */
	async resume(
		graphId: string,
		threadId: string,
		interrupt: PendingInterrupt,
		value: unknown,
		opts: { config?: Record<string, unknown> } = {},
	): Promise<StartedRun> {
		const server = this.connectionOf(graphId);
		if (!server) throw new Error(`${graphId} is not attached`);
		const name = this.newRunName(graphId);
		const resumeStart = resumeStartOf(interrupt, value);
		// grades#1252, run-config#1254: a resume runs the case and config of the newest run on its thread
		const labels = labelsOfThread(this.records, graphId, threadId);
		const config = opts.config ?? labels.config;
		const stream = RunStream.start(server, threadId, {
			assistantId: graphId,
			...resumeStart,
			streamMode: [...BENCH_STREAM_MODES],
			streamSubgraphs: true,
			streamResumable: true,
			metadata: this.metadataOf(name),
			...(config ? { config: { configurable: config } } : {}),
		});
		const { costCounted } = await this.startFollowing(
			server,
			{ graphId, name, threadId },
			stream,
			{
				// a resume's Command is no graph input: @last and @example skip it (R13)
				input: undefined,
				...(labels.caseName ? { caseName: labels.caseName } : {}),
				...(config ? { config } : {}),
			},
		);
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
		return {
			graphId,
			name,
			threadId,
			recorded: !costCounted,
			...(costCounted ? { costCounted } : {}),
		};
	}

	wait(
		run: { graphId: string; name: string },
		forMs: number,
	): Promise<WaitOutcome> {
		const held = this.records.runs.get(run);
		// L-1: an app's run is read from its capture, never from a server: its calls are its progress
		if (held && isHookRun(held))
			return waitForRun(
				{
					status: () => this.records.runs.get(run)?.status,
					parts: () => this.records.captured.countOfRunTree(held.runId),
					unreachable: () => false,
				},
				forMs,
			);
		return waitForRun(
			{
				status: () => this.records.runs.get(run)?.status,
				parts: () => this.followed.partsOf(run),
				// a stream still read is its server reached, whatever the watch's last check said
				unreachable: () =>
					!this.followed.isReading(run) && this.unreachable(run.graphId),
			},
			forMs,
		);
	}

	/** At the instance's start: every run this checkout left running is joined again by its last event id (D17). */
	rejoinRunning(): void {
		for (const run of this.records.runs.list({
			checkout: this.context.folder,
			limit: RUNS_SCAN_MAX,
		})) {
			// L-1: an app's run is no server's to ask: the intake closes it from its root's end, or its process's
			if (terminal.includes(run.status) || isHookRun(run)) continue;
			void this.settleLeftRunning({ ...run, byBench: run.byBench });
		}
	}

	/**
	 * A run recorded running that this instance does not follow (it stopped while the run ran): the server is asked for
	 * the run once. A final answer is written as the run's end, a run still running is joined, and a server gone or
	 * not knowing the run leaves it `unknown`, recorded once.
	 */
	async settleLeftRunning(
		run: FollowedRun & { lastEventId?: string },
	): Promise<void> {
		const server = this.connectionOf(run.graphId);
		const held = server
			? await ServerRuns.get(server, run.threadId, run.runId).catch(
					() => undefined,
				)
			: undefined;
		if (!server || !held) {
			// a thread waiting for a human stays as recorded: its server being away does not say how it ends
			if ("threadStatus" in run && run.threadStatus === "interrupted") return;
			this.followed.leaveUnknown(run);
			return;
		}
		await this.rejoinOne(server, run);
	}

	/** A run that ended while the instance was down is closed from its thread; one still running is joined (R23). */
	private async rejoinOne(
		server: ServerConnection,
		run: FollowedRun & { lastEventId?: string },
	) {
		if (await this.followed.end(server, run)) {
			// D35: closed from its thread with nothing replayed: its calls completed from the thread's state
			await Calls.fromState(this.context, run, server);
			return;
		}
		const stream = RunStream.join(server, run.threadId, run.runId, {
			...(run.lastEventId ? { lastEventId: run.lastEventId } : {}),
		});
		await this.followed.follow(server, run, stream, true);
	}

	private attachedAt(url: string): string | undefined {
		return this.records.servers.list().find((server) => server.url === url)
			?.attachedAt;
	}

	/**
	 * From when a server's outside runs are kept: its attach (D19: one that ended before is not imported), or the open
	 * recording's start when later (recording#D3). Fixed, never the last look's time: a turn sent while its thread's
	 * earlier one was read is seen some looks later, and is kept (runs-cases-waves#D1).
	 */
	private keptFromMs(url: string, recordingSince: string): number {
		const attachedAt = this.attachedAt(url);
		return Math.max(
			Date.parse(recordingSince),
			attachedAt ? Date.parse(attachedAt) : 0,
		);
	}

	/** The server's threads that moved since a time, the last moved first. */
	private async threadsMovedSince(
		server: ServerConnection,
		since: string,
	): Promise<Thread[]> {
		const moved = new Map<string, Thread>();
		for (let offset = 0; ; offset += MOVED_THREADS_PAGE) {
			const page = await Threads.search(server, {
				limit: MOVED_THREADS_PAGE,
				offset,
				sortBy: "updated_at",
			});
			const knownBefore = moved.size;
			for (const thread of page)
				if (Date.parse(thread.updated_at) >= Date.parse(since))
					moved.set(thread.thread_id, thread);
			// a page not all new: the rest moved before
			if (moved.size - knownBefore < MOVED_THREADS_PAGE)
				return [...moved.values()];
		}
	}

	/** One tick for one server that is up (D19): runs on its attached graphs that no one here started are recorded. */
	async observe(url: string): Promise<void> {
		const server = this.discovery.connectionTo(url);
		const nowIso = this.context.clock().toISOString();
		// kept in the records, so a start catches up on what ran while the instance was down (R17)
		const sinceKey = `${OBSERVED_SINCE_KEY}${url}`;
		const lastLook = this.records.meta.get(sinceKey);
		// the first look at this server counts from its attach, not from now (T5, R1)
		const threads = await this.threadsMovedSince(
			server,
			lastLook ?? this.attachedAt(url) ?? nowIso,
		);
		// runs whose server stopped answering past every rejoin: settled now that it answers
		for (const left of this.followed.takeLeftForServer())
			if (this.discovery.graphRow(left.graphId)?.url === url)
				await this.settleLeftRunning(left);
		let lookedUpToMs = Date.parse(nowIso);
		for (const thread of threads) {
			// T38: a thread whose run this bench reads now moves each second; listed once its run ends, so it still counts
			// as moved then
			if (this.followed.followsThread(thread.thread_id)) {
				lookedUpToMs = Math.min(lookedUpToMs, Date.parse(thread.updated_at));
				continue;
			}
			this.leftInterrupted(thread.thread_id, thread.status);
			for (const run of await ServerRuns.list(server, thread.thread_id))
				await this.observeRun(server, url, thread.metadata, run);
		}
		// written once every thread was looked at: a list the server failed to give is asked again. Nothing moved, nothing
		// written, so an idle bench writes nothing and no page reads again
		const lookedUpTo = new Date(lookedUpToMs).toISOString();
		if (threads.length && lookedUpTo !== lastLook)
			this.records.meta.set(sinceKey, lookedUpTo);
	}

	/** A recorded interrupted thread that left `interrupted`, whoever resumed it, is no longer listed (R15, D21). */
	private leftInterrupted(threadId: string, status: string) {
		if (status === "interrupted") return;
		for (const run of this.records.runs.list({ limit: RUNS_SCAN_MAX }))
			if (run.threadId === threadId && run.threadStatus === "interrupted") {
				this.records.runs.update(run, { threadStatus: status });
				this.records.activity.add({
					kind: "event",
					act: false,
					graphId: run.graphId,
					run: run.name,
					text: `${run.graphId}/thread:${threadId} resumed`,
					mark: graphMarkNow(this.records, run),
				});
			}
	}

	private async observeRun(
		server: ServerConnection,
		url: string,
		threadMetadata: Record<string, unknown>,
		run: Run,
	) {
		if (this.knownRunIds.has(run.run_id)) return;
		// a server attached from two checkouts: the other one's watch kept it
		if (this.records.runs.ofRunId(run.run_id)) return;
		const metadata = run.metadata ?? {};
		const isOurs = metadata.gbench_folder === this.records.project.id;
		// our own run whose start gave up before the server named it: adopted once the start is past its bound, whenever
		// its thread moves, so the run is recorded once and a retry never pays for it twice
		const adopted =
			isOurs &&
			typeof metadata.gbench_run === "string" &&
			Date.now() - Date.parse(run.created_at) > RUN_START_LIMIT_MS
				? metadata.gbench_run
				: undefined;
		if (isOurs && !adopted) return;
		// recording#D3: while the bench does not record, an outside run is not kept either
		const recording = this.records.recordings.current();
		if (recording === undefined) return;
		if (
			!adopted &&
			Date.parse(run.created_at) < this.keptFromMs(url, recording.startedAt)
		)
			return;
		const graphId =
			this.discovery.graphOfAssistant(run.assistant_id) ??
			(typeof threadMetadata.graph_id === "string"
				? threadMetadata.graph_id
				: undefined);
		if (!graphId || this.discovery.graphRow(graphId)?.url !== url) return;
		this.knownRunIds.add(run.run_id);
		const name =
			adopted && !this.namesOf(graphId).includes(adopted)
				? adopted
				: this.newRunName(graphId);
		const startedBy = adopted ? BENCH_STARTER : startedByOf(run);
		const ended = terminal.includes(run.status as RunStatus);
		this.records.runs.create({
			graphId,
			name,
			threadId: run.thread_id,
			runId: run.run_id,
			startedBy,
			byBench: Boolean(adopted),
			...(run.created_at
				? { startedAt: new Date(run.created_at).toISOString() }
				: {}),
			input: (run.kwargs as { input?: unknown } | undefined)?.input,
			// the checkout its server is attached from, as it was when the run came in: what the app is taken to run on
			// (runs-cases-waves, rule 11)
			worktree: this.context.folder,
			commit: commitNowOf(this.context.folder),
			branch: branchOf(this.context.folder),
			status: ended ? (run.status as RunStatus) : "running",
		});
		this.records.activity.add({
			kind: "event",
			act: false,
			graphId,
			run: name,
			text: adopted
				? `run ${graphId}/${name} started (recorded once its server named it)`
				: `outside run ${graphId}/${name} started by ${startedBy}`,
			...(ended
				? {}
				: {
						mark: graphMarkWithRunning(this.records, {
							graphId,
							name,
							threadId: run.thread_id,
						}),
					}),
		});
		const followed: FollowedRun = {
			graphId,
			name,
			threadId: run.thread_id,
			runId: run.run_id,
			// a late join: its calls are read from its state at its end, as an outside run's
			byBench: false,
		};
		const finish = async () => {
			await this.followed.end(server, followed, undefined, true);
			await this.recordHistory(server, followed);
			await Calls.fromState(this.context, followed, server);
		};
		if (ended) {
			await finish();
			return;
		}
		const stream = RunStream.join(server, run.thread_id, run.run_id);
		void this.followed
			.follow(server, followed, stream, true)
			.then(() => this.recordHistory(server, followed))
			.then(() => Calls.fromState(this.context, followed, server));
	}

	/** An outside run's root nodes, read from the thread's history at its end (D19). */
	private async recordHistory(server: ServerConnection, run: FollowedRun) {
		const history = await Threads.history(server, run.threadId, {
			limit: HISTORY_STATES_MAX,
		}).catch(() => []);
		const recorded = this.records.tasks
			.list(run)
			.filter((task) => !task.namespace)
			.map((task) => `${task.step} ${task.node}`);
		for (const next of nodesRanInHistory(history, run.runId, recorded))
			this.records.tasks.add(run, {
				namespace: "",
				node: next.node,
				taskId: `${next.checkpointId}:${next.node}`,
				step: next.step,
				startedAt: next.createdAt ?? this.context.clock().toISOString(),
			});
	}
}

/** When the server made the run; undefined where it does not say, or not soon. */
async function createdAtOf(
	server: ServerConnection,
	threadId: string,
	runId: string,
): Promise<number | undefined> {
	const run = await Promise.race([
		ServerRuns.get(server, threadId, runId).catch(() => undefined),
		Bun.sleep(RUN_FACTS_LIMIT_MS).then(() => undefined),
	]);
	return run?.created_at ? Date.parse(run.created_at) || undefined : undefined;
}

/** Names given out, recorded or not yet: a bench run waits on its stream before its row exists, while the observer names outside runs. */
const givenNamesOf = (records: Records): Map<string, Set<string>> =>
	RecordsOf.memoryOf(records, "given names", () => new Map());

const folderRunsByRecords = new WeakMap<Records, FolderRuns>();

export function folderRunsOf(context: InstanceContext): FolderRuns {
	const known = folderRunsByRecords.get(context.records);
	if (known) return known;
	const opened = new FolderRuns(context.records, context);
	folderRunsByRecords.set(context.records, opened);
	return opened;
}
