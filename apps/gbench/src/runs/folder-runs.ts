// The runs of one folder (plan §3 runs): start, resume and wait on the bench's runs, observe the others (D19),
// rejoin at start the ones recorded running (D17). Writes the records; the verbs render.

import { EXIT, type RunStatus } from "@graph-bench/contracts";
import {
	AgentServer,
	type PendingInterrupt,
	pendingInterruptOf,
	type Run,
	RunStream,
	resumeStartOf,
	type ServerConnection,
	ServerRefused,
	Runs as ServerRuns,
	type StreamPart,
	seedCandidatesOf,
	Threads,
} from "@graph-bench/langgraph";
import { Calls } from "../calls";
import { type AttachedGraphs, Discovery } from "../discovery";
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";
import { subgraphHint } from "./node-hint";
import { commitOf, labelsOfThread } from "./run-labels";

type InstanceContext = VerbContext<Records>;

import {
	BENCH_STARTER,
	BENCH_STREAM_MODES,
	HISTORY_STATES_MAX,
	OBSERVED_SINCE_KEY,
	OUTSIDE_THREADS_PER_TICK,
	RUN_START_LIMIT_MS,
	RUNS_SCAN_MAX,
} from "./consts";
import {
	type FollowedRun,
	FollowedRuns,
	graphMarkNow,
	graphMarkWithRunning,
} from "./followed-runs";
import { nextRunName } from "./run-names";
import { startedByOf } from "./run-starters";
import { type WaitOutcome, waitForRun } from "./run-waiting";
import { NOT_A_GIT_REPOSITORY } from "./run-words";

export interface StartedRun {
	graphId: string;
	name: string;
	threadId: string;
	/** False when the bench does not record (recording#D3): the run went to its server, nothing of it is kept. */
	recorded: boolean;
	/** run-node#1247: the node the thread was written "as" before a `run --node`. */
	seededAs?: string;
}

/** run-node#1247: `run --node`: the node, the seed written before it, and whether the graph runs on after it. */
interface NodeStart {
	name: string;
	seed?: unknown;
	continue?: boolean;
}

/** A run that could not start: its words, and the exit (1 failed, 2 refused, 5 server unreachable, PD33). */
export class RunStartFailed extends Error {
	constructor(
		message: string,
		readonly exit:
			| typeof EXIT.failed
			| typeof EXIT.refused
			| typeof EXIT.serverUnreachable,
	) {
		super(message);
	}
}

const terminal: RunStatus[] = ["success", "error", "interrupted", "timeout"];

/** The runs of one folder's records: the bench's own, followed, and the others' observed (plan §3 runs). */
export class FolderRuns {
	readonly followed: FollowedRuns;
	readonly discovery: AttachedGraphs;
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
		return this.discovery.connectionOf(graphId);
	}

	unreachable(graphId: string): boolean {
		const state = this.discovery.graphRow(graphId)?.state;
		return state === "cant-reach" || state === "gone";
	}

	/** Names given out, recorded or not yet: a bench run waits on its stream before its row exists, while the observer names outside runs. */
	private readonly givenNames = new Map<string, Set<string>>();

	/** The graph's next `r<n>`, given once: a bench run and an observed one never share it. */
	newRunName(graphId: string): string {
		const given = this.givenNames.get(graphId) ?? new Set<string>();
		const name = nextRunName([...this.namesOf(graphId), ...given]);
		given.add(name);
		this.givenNames.set(graphId, given);
		return name;
	}

	namesOf(graphId: string): string[] {
		return this.records.runs
			.list({ graphId, limit: RUNS_SCAN_MAX })
			.map((run) => run.name);
	}

	/**
	 * Reads the stream up to its `metadata` part (the run's id), records the run, follows the rest in the background.
	 * While the bench does not record (recording#D3), the stream is left there (the run goes on, `on_disconnect:
	 * continue`) and nothing is kept: false.
	 */
	private async startFollowing(
		server: ServerConnection,
		run: Omit<FollowedRun, "runId" | "byBench">,
		stream: AsyncIterable<StreamPart>,
		recorded: {
			input: unknown;
			label?: string;
			noExp?: boolean;
			startedAtNode?: string;
			/** grades#1252: the case the run ran. */
			caseName?: string;
			/** run-config#1254: the run's `configurable`. */
			config?: Record<string, unknown>;
		},
	): Promise<boolean> {
		const iterator = stream[Symbol.asyncIterator]();
		const first = await Promise.race([
			iterator.next(),
			Bun.sleep(RUN_START_LIMIT_MS).then(() => "silent" as const),
		]);
		if (first === "silent")
			throw new RunStartFailed(
				`the server sent nothing in ${RUN_START_LIMIT_MS / 1000} s`,
				EXIT.serverUnreachable,
			);
		const metadata = first.done
			? undefined
			: (first.value.data as { run_id?: string });
		const runId = metadata?.run_id;
		if (!runId)
			throw new RunStartFailed("the server's stream named no run", EXIT.failed);
		this.knownRunIds.add(runId);
		if (this.records.recordings.current() === undefined) {
			await iterator.return?.();
			return false;
		}
		this.records.runs.create({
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
			commit: commitOf(this.context.folder),
			status: "running",
			...this.experimentTagOf(recorded.noExp),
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
		return true;
	}

	/** exp-spend: a bench run carries the experiment open now, its cost reported there; `--no-exp` leaves it out. */
	private experimentTagOf(noExp: boolean | undefined): { experiment?: number } {
		if (noExp) return {};
		const open = this.records.experiments.current();
		return open ? { experiment: open.id } : {};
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
			/** exp-spend: not counted under the open experiment. */
			noExp?: boolean;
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
		const recorded = await this.startFollowing(
			server,
			{ graphId, name, threadId: thread.thread_id },
			stream,
			{
				// run-node#1247: a node's input is no graph input; @last and @example skip it, as a resume's
				input: node ? undefined : input,
				...(opts.label ? { label: opts.label } : {}),
				...(opts.noExp ? { noExp: true } : {}),
				...(node ? { startedAtNode: node.name } : {}),
				...(opts.caseName ? { caseName: opts.caseName } : {}),
				...(opts.config ? { config: opts.config } : {}),
			},
		);
		return {
			graphId,
			name,
			threadId: thread.thread_id,
			recorded,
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
		return pendingInterruptOf(thread, state);
	}

	/** A new run on the thread, with no interrupt_before/after (D21). */
	async resume(
		graphId: string,
		threadId: string,
		interrupt: PendingInterrupt,
		value: unknown,
		opts: { noExp?: boolean; config?: Record<string, unknown> } = {},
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
		const recorded = await this.startFollowing(
			server,
			{ graphId, name, threadId },
			stream,
			{
				// a resume's Command is no graph input: @last and @example skip it (R13)
				input: undefined,
				...(opts.noExp ? { noExp: true } : {}),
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
		return { graphId, name, threadId, recorded };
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
			// a thread waiting for a person stays as recorded: its server being away does not say how it ends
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

	/** When the server's graphs were attached: the earliest `since` of its graph rows. */
	private attachedAt(url: string): string | undefined {
		return this.records.graphs
			.list()
			.filter((graph) => graph.url === url)
			.map((graph) => graph.since)
			.sort()[0];
	}

	/** One tick for one server that is up (D19): runs on its attached graphs that no one here started are recorded. */
	async observe(url: string): Promise<void> {
		const server = this.discovery.connectionTo(url);
		const nowIso = this.context.clock().toISOString();
		// kept in the records, so a start catches up on what ran while the instance was down (R17)
		const sinceKey = `${OBSERVED_SINCE_KEY}${url}`;
		// the first look at this server counts from its attach, not from now: runs that ended before the attach are not
		// imported (D19), one started between the attach and this tick is (T5, R1)
		const since =
			this.records.meta.get(sinceKey) ?? this.attachedAt(url) ?? nowIso;
		const threads = await Threads.search(server, {
			limit: OUTSIDE_THREADS_PER_TICK,
			sortBy: "updated_at",
		});
		this.records.meta.set(sinceKey, nowIso);
		for (const thread of threads) {
			if (Date.parse(thread.updated_at) < Date.parse(since)) continue;
			this.leftInterrupted(thread.thread_id, thread.status);
			const runs = await ServerRuns.list(server, thread.thread_id);
			for (const run of runs.slice().reverse())
				await this.observeRun(server, url, thread.metadata, run, since);
		}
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
		since: string,
	) {
		if (this.knownRunIds.has(run.run_id)) return;
		if (Date.parse(run.created_at) < Date.parse(since)) return;
		// recording#D3: while the bench does not record, an outside run is not kept either
		if (this.records.recordings.current() === undefined) return;
		const metadata = run.metadata ?? {};
		if (metadata.gbench_folder === this.records.project.id) return;
		const graphId =
			this.discovery.graphOfAssistant(run.assistant_id) ??
			(typeof threadMetadata.graph_id === "string"
				? threadMetadata.graph_id
				: undefined);
		if (!graphId || this.discovery.graphRow(graphId)?.url !== url) return;
		this.knownRunIds.add(run.run_id);
		const name = this.newRunName(graphId);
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
			byBench: false,
		};
		const finish = async () => {
			await this.followed.end(server, followed);
			await this.recordHistory(server, followed);
			await Calls.fromState(this.context, followed, server);
		};
		if (ended) {
			await finish();
			return;
		}
		const stream = RunStream.join(server, run.thread_id, run.run_id);
		void this.followed
			.follow(server, followed, stream)
			.then(() => this.recordHistory(server, followed))
			.then(() => Calls.fromState(this.context, followed, server));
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

const folderRunsByRecords = new WeakMap<Records, FolderRuns>();

export function folderRunsOf(context: InstanceContext): FolderRuns {
	const known = folderRunsByRecords.get(context.records);
	if (known) return known;
	const opened = new FolderRuns(context.records, context);
	folderRunsByRecords.set(context.records, opened);
	return opened;
}

/**
 * run-node#1247: a thread where only the node will run: the node checked against the drawing, then, per candidate
 * (sinks, then nodes that can end the graph), `{}` written "as" `__start__` and the seed "as" the candidate, until one
 * leaves nothing to run next.
 */
async function seededThreadOf(
	server: ServerConnection,
	graphId: string,
	node: NodeStart,
): Promise<{ threadId: string; asNode: string }> {
	const { nodes, candidates } = seedCandidatesOf(
		await AgentServer.graph(server, graphId),
	);
	if (!nodes.includes(node.name)) {
		const inner = (
			await AgentServer.graph(server, graphId, { xray: true })
		).nodes
			.map((each) => each.id)
			.find((id) => id === node.name || id.endsWith(`:${node.name}`));
		const parent = inner?.split(":")[0];
		throw new RunStartFailed(
			parent && inner?.includes(":")
				? `${node.name} is inside the subgraph ${parent}; --node takes a top-level node: ${nodes.join(", ")}\n${subgraphHint(inner)}`
				: `no node ${node.name} in ${graphId}; its nodes: ${nodes.join(", ")}`,
			EXIT.refused,
		);
	}
	for (const asNode of candidates) {
		const thread = await Threads.create(server, { graph_id: graphId });
		try {
			// the double seed: START consumed first (else the Python server runs it with the goto), the seed written once
			await Threads.writeState(server, thread.thread_id, {
				values: {},
				asNode: "__start__",
			});
			await Threads.writeState(server, thread.thread_id, {
				values: node.seed ?? {},
				asNode,
			});
			if ((await Threads.state(server, thread.thread_id)).next.length === 0)
				return { threadId: thread.thread_id, asNode };
		} catch (error) {
			// a router that cannot read this seed: the next candidate
			if (!(error instanceof ServerRefused)) throw error;
		}
	}
	throw new RunStartFailed(
		`--node needs the seed to end the graph: the thread is written "as" a node after which nothing runs (a node leading only to the end, or a router that ends on this state); none of ${candidates.join(", ") || "its nodes"} did. Give a --state-file that ends the graph.`,
		EXIT.refused,
	);
}
