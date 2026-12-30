// One sample (node-replay#D5, #D6): a thread on the version's server, the case's state written as the node before it (a
// nested case: the top graph's first, then each subgraph's under its pending task, down to the node's own), run with no input up to the node, or a
// node routed by `Command` reached by a goto (NEW-12, replay-start.ts), or `--through` a later one, with the recorded
// configurable and `gbench: {replay, at}`. A whole graph's case (store-capture §3, §5): its input on a new thread, every
// node run, the thread's final state a node named after the graph, and its store lines, on the private store the hook
// seeds from the case's pinned seed, the sample's `store`.

import { readFileSync } from "node:fs";
import type { StoreLine } from "@graph-bench/contracts";
import {
	RunStream,
	ServerRefused,
	type StreamPart,
	type ThreadState,
	Threads,
	type ThreadTask,
} from "@graph-bench/langgraph";
import { Calls } from "../calls";
import { Cases, enclosingOf } from "../cases";
import { caseStoreView } from "../compare";
import { processIsAlive } from "../lib/process-alive";
import { REPLAYABLE_GRAPHS_HINT } from "../lib/replayable-graphs-hint";
import type {
	CapturedCallRecord,
	CaseParent,
	CaseRecord,
	Records,
	SampleRecord,
} from "../records";
import { REPLAY_MINUTES_DEFAULT, Versions } from "../versions";
import { CAPTURE_SETTLE_MS } from "./consts";
import { lostCauseOf, rateLimitOf } from "./failure-cause";
import type { ReplayTarget } from "./replay-check";
import { ReplayEnded } from "./replay-ended";
import { type ReplayStart, replayStartOf } from "./replay-start";
import { type PriceOfCall, SampleFold } from "./sample-fold";
import { withSent } from "./sample-sent";
import { isUsed } from "./words-used";

/** The capture hook's calls of one Agent Server run, read now; none when the version's server captures nothing. */
export type CapturedOfRun = (runId: string) => CapturedCallRecord[];

/** The store lines of one replay, every entry of it, in order, read now; none when its server's hook wrote none. */
type StoreOfReplay = (replay: string) => StoreLine[];

/** What a hint line of a server's failure begins with. */
const HINT = "hint: ";
/** A key given and refused: what to put right before the same line sends the replay again. */
const KEY_REFUSED =
	"put the key its server sends with right first, in the env file its langgraph.json names or the shell gbench runs in, then gbench --stop and run again";

/** A replay that never came back: not counted, the same line sends it again. */
const neverCameBack = (id: string, why: string, putRight?: string) =>
	new ReplayEnded(
		{ kind: "lost", ...(putRight ? { putRight } : {}) },
		`${id} never came back: ${why}`,
	);

/** The graph's own entry: writing `{}` as it first leaves nothing of START to run (run-node#1247's double seed). */
const ENTRY = "__start__";

export async function replayOnce(
	target: ReplayTarget,
	found: CaseRecord,
	{
		id,
		through,
		safe = [],
		minutesAtMost = REPLAY_MINUTES_DEFAULT,
		priceOf,
		capturedOf,
		storeOf,
	}: {
		id: string;
		/** The later step it runs on to, stopping before any step not under `safe`. */
		through?: string;
		safe?: readonly string[];
		/** How long it may run: the project's `replay."minutes at most"`. */
		minutesAtMost?: number;
		priceOf: PriceOfCall;
		capturedOf?: CapturedOfRun;
		storeOf?: StoreOfReplay;
	},
): Promise<Omit<SampleRecord, "at">> {
	const { connection, assistantId } = target;
	const isWhole = Cases.isWholeGraph(found);
	const own = (found.parent ?? found).node;
	const unsafe = through
		? target.steps.filter((step) => step !== own && !safe.includes(step))
		: [];
	const { threadId, start } = isWhole
		? await threadOfInput(target, found, id)
		: await threadAtNode(target, found, id);
	const fold = new SampleFold(priceOf);
	const startedMs = performance.now();
	const signal = AbortSignal.timeout(minutesAtMost * 60_000);
	const parts: AsyncIterable<StreamPart> = RunStream.start(
		connection,
		threadId,
		{
			assistantId,
			...start,
			streamMode: ["events", "updates"],
			streamSubgraphs: true,
			streamResumable: false,
			// given up, or its bench killed, it spends nothing more on a server that stays up (runs-cases-waves S20.2)
			onDisconnect: "cancel",
			metadata: { gbench_replay: id },
			// a nested node: its subgraph runs on to its end, the parent stops after it (node-replay#D6)
			...(isWhole ? {} : { interruptAfter: [through ?? own] }),
			...(unsafe.length ? { interruptBefore: unsafe } : {}),
			config: {
				configurable: {
					...found.configurable,
					gbench: { replay: true, at: found.startedAt },
				},
				// T139: under the recursion limit its run was recorded with
				...(found.recursionLimit
					? { recursion_limit: found.recursionLimit }
					: {}),
			},
			signal,
		},
	);
	/** A replay that leaves no sample, with what its calls cost all the same. */
	const paid = (error: ReplayEnded): ReplayEnded => {
		error.spent = fold.sample().cost;
		return error;
	};
	try {
		for await (const part of parts) fold.part(part);
	} catch (error) {
		if (!signal.aborted)
			throw paid(
				// V1-5: a server killed mid-stream is met here, not at the state write: said as gone wherever it is met
				neverCameBack(
					id,
					(await isServerGone(target))
						? serverGoneWords(target)
						: `its server's stream broke: ${(error as Error).message}`,
				),
			);
	}
	if (signal.aborted)
		throw paid(
			neverCameBack(
				id,
				`it ran past ${minutesAtMost} min, the most a replay may: "replay": { "minutes at most": <n> } in the project's gbench.json gives it longer`,
			),
		);
	// a nested node's subgraph ran on to its end: only the node's own output is kept, every call still is (node-replay#D6)
	const parentNode = found.parent?.node;
	const folded = fold.sample((node, namespace) =>
		parentNode
			? node === found.node ||
				(through !== undefined && !namespace.length && node !== parentNode)
			: true,
	);
	if (through && !fold.error && !folded.nodes.some(isAt(through))) {
		const { next } = await Threads.state(connection, threadId);
		const stop = next.find((step) => unsafe.includes(step));
		if (stop)
			throw paid(
				new ReplayEnded(
					{ kind: "unsafe" },
					`${target.version.name} comes to ${stop} on ${found.name} before ${through}, and it is not under "safe to replay": list it once it writes and sends nothing for real`,
				),
			);
	}
	const captured =
		capturedOf && fold.runId
			? await settledCaptures(capturedOf, fold.runId, folded.calls.length)
			: [];
	const calls = captured.length
		? withSent(folded.calls, captured)
		: folded.calls;
	const whole = isWhole
		? await wholeGraphOf(target, threadId, fold.runId, found, id, storeOf)
		: undefined;
	const sample = {
		id,
		caseName: found.name,
		version: target.version.name,
		commit: target.version.commit,
		...(through ? { through } : {}),
		sources: found.input,
		...folded,
		...(through
			? {
					nodes: await withUse(
						{ nodes: folded.nodes, calls },
						found,
						through,
						() => stateBefore(target, threadId, through),
					),
				}
			: {}),
		...(whole?.final ? { nodes: [...folded.nodes, whole.final] } : {}),
		...(whole?.store ? { store: whole.store } : {}),
		calls,
		ms: Math.round(performance.now() - startedMs),
	};
	if (!fold.error) return sample;
	const { name, text } = fold.error;
	const failed = `${name ? `${name}: ` : ""}${text}`;
	const cause = lostCauseOf(fold.error, captured);
	const limited = cause && rateLimitOf(fold.error, captured);
	if (limited)
		throw paid(
			new ReplayEnded(
				{ kind: "limited", retryAfterMs: limited.retryAfterMs },
				`${id} met the model's rate limit on ${target.version.name}: ${failed}`,
			),
		);
	// V1-51: the server's own words, and how it gets its environment where a key or variable was missing; best effort,
	// never in the way of the failure itself
	const lines = await Versions.failureLinesOf(target.served?.log, failed).catch(
		(): string[] => [],
	);
	const hint = cause?.isKey
		? lines.find((line) => line.startsWith(HINT))
		: undefined;
	const inLog = lines
		.filter((line) => line !== hint)
		.map((line) => `\n${line}`)
		.join("");
	if (cause)
		throw paid(
			neverCameBack(
				id,
				`${cause.why} · ${failed}${inLog}`,
				cause.isKey ? (hint?.slice(HINT.length) ?? KEY_REFUSED) : undefined,
			),
		);
	// T139: a replay that reached the recursion limit says so, the limit used named
	const recursion = recursionWords(failed, found.recursionLimit);
	throw new ReplayEnded(
		{ kind: "crashed", sample: { ...sample, failed } },
		`${id} crashed on ${target.version.name}: ${failed}${recursion ? `\n${recursion}` : ""}${inLog}`,
	);
}

/** LangGraph's limit when the invoke gives none. */
const DEFAULT_RECURSION_LIMIT = 25;

/** T139: a GraphRecursionError said for what it is: the limit the replay ran under, and the line that raises it. */
export function recursionWords(
	failed: string,
	recursionLimit: number | undefined,
): string | undefined {
	if (!/GraphRecursionError|Recursion limit of \d+ reached/.test(failed))
		return undefined;
	const used = recursionLimit
		? `${recursionLimit}, the recorded run's`
		: `LangGraph's default ${DEFAULT_RECURSION_LIMIT}: the recorded run gave none`;
	return `the replay reached its recursion limit, ${used} ${REPLAYABLE_GRAPHS_HINT}\nfill: recursionLimit in the config your app invokes the graph with, then record its runs again`;
}

const isAt =
	(step: string) =>
	({ node }: { node: string }) =>
		node === step;

/**
 * The sample's outputs, the later step's saying whether it was given words the case's node wrote: in its model calls, or,
 * where it makes none, in the state it ran on. A state that cannot be read says nothing.
 */
async function withUse(
	{ nodes, calls }: Pick<SampleRecord, "nodes" | "calls">,
	found: CaseRecord,
	through: string,
	stateGiven: () => Promise<unknown>,
): Promise<SampleRecord["nodes"]> {
	if (!nodes.some(isAt(through))) return nodes;
	const asked = calls.filter(({ step }) => step === through);
	const read = asked.length
		? asked.map(({ request }) => request)
		: await stateGiven().catch(() => undefined);
	if (read === undefined) return nodes;
	const isUsing = isUsed({
		wrote: nodes.filter(isAt(found.node)).map(({ output }) => output),
		given: [found.input, found.parent?.values],
		read,
	});
	return nodes.map((each) =>
		each.node === through ? { ...each, isUsing } : each,
	);
}

/** States read back from the end of a replay to the one before its last step. */
const STATES_BACK = 10;

/** The thread's values as the step was about to run. */
async function stateBefore(
	{ connection }: ReplayTarget,
	threadId: string,
	step: string,
): Promise<unknown> {
	const states = await Threads.history(connection, threadId, {
		limit: STATES_BACK,
	});
	return states.find(({ next }) => next.includes(step))?.values;
}

/**
 * A new thread holding the case's state, written as the node before it (a nested case: the top graph's, then each
 * subgraph's under its pending task, at any depth), and how the run starts there. Nothing is sent to a model yet: a write the server refuses is a
 * refusal (exit 2), never a failed sample.
 */
async function threadAtNode(
	target: ReplayTarget,
	found: CaseRecord,
	id: string,
): Promise<{ threadId: string; start: ReplayStart }> {
	const { connection } = target;
	const top = found.parent ?? found;
	const topValues = found.parent ? found.parent.values : found.input;
	try {
		const { thread_id: threadId } = await Threads.create(connection, {
			graph_id: found.graph,
		});
		await stateWritten(target, threadId, topValues, top.asNode);
		const state = await Threads.state(connection, threadId);
		const start = replayStartOf(found, state.next, target.version.name);
		const enclosing = enclosingOf(found);
		let tasks = state.tasks;
		let within = "";
		for (const [depth, level] of enclosing.entries()) {
			const pending = tasks.find((task) => task.name === level.node);
			within = `${within ? `${within}|` : ""}${level.node}:${pending?.id}`;
			const inner = enclosing[depth + 1];
			await Threads.writeState(connection, threadId, {
				values: inner ? inner.values : found.input,
				asNode: (inner ?? found).asNode,
				checkpointNs: within,
			});
			if (inner)
				tasks = pendingWithin(
					await Threads.state(connection, threadId, { subgraphs: true }),
					enclosing.slice(0, depth + 1),
				);
		}
		return { threadId, start };
	} catch (error) {
		throw stateRefused(target, error, id);
	}
}

const LOG_LINES_SHOWN = 5;

/** Its process has exited, or nothing listens on its port any more. */
async function isServerGone({ served, connection }: ReplayTarget) {
	if (!processIsAlive(served.pid)) return true;
	return Threads.search(connection, { limit: 1 }).then(
		() => false,
		(error: unknown) => error instanceof ServerRefused && error.nothingListens,
	);
}

/** A new thread for a whole graph's case, the state the runs before it left written first: its input given at the start (store-capture §3). */
async function threadOfInput(
	target: ReplayTarget,
	found: CaseRecord,
	id: string,
): Promise<{ threadId: string; start: ReplayStart }> {
	try {
		const { thread_id: threadId } = await Threads.create(target.connection, {
			graph_id: found.graph,
		});
		const { threadBefore } = found;
		if (threadBefore) {
			const { asNode = "" } = threadBefore;
			await stateWritten(
				target,
				threadId,
				threadBefore.values,
				// a version without that node: any of its nodes writes the same state, the input starts the graph anew
				target.steps.includes(asNode) ? asNode : (target.steps[0] ?? asNode),
			);
		}
		return { threadId, start: { input: found.input } };
	} catch (error) {
		throw stateRefused(target, error, id);
	}
}

/** A thread's first state, written as this node of its graph. */
async function stateWritten(
	{ connection }: ReplayTarget,
	threadId: string,
	values: unknown,
	asNode: string,
): Promise<void> {
	if (asNode !== ENTRY)
		await Threads.writeState(connection, threadId, {
			values: {},
			asNode: ENTRY,
		});
	await Threads.writeState(connection, threadId, { values, asNode });
}

/** Why a thread could not be made ready: its server gone or silent, else the state refused by this version. */
function stateRefused(
	target: ReplayTarget,
	error: unknown,
	id: string,
): unknown {
	if (!(error instanceof ServerRefused)) return error;
	if (error.nothingListens) return neverCameBack(id, serverGoneWords(target));
	if (error.isUnansweredInTime)
		return neverCameBack(id, unansweredWords(target, error));
	return new ReplayEnded(
		{ kind: "refused" },
		`not replayable: ${target.version.name}'s server refused the case's state (${error.message})`,
	);
}

/** V8-1: `/threads: no answer in time (TimeoutError): v1's server is up and answers nothing; its log: <path>`. */
function unansweredWords(
	{ version, served }: ReplayTarget,
	error: ServerRefused,
): string {
	return `${error.message}: ${version.name}'s server is up and answers nothing${served.log ? `; its log: ${served.log}` : ""}`;
}

/**
 * A whole graph's run read back (store-capture §3, §5): the thread's final state as a node named after the graph, and its
 * store against the case's seed, from the lines its server's hook wrote; none read where the hook wrote none.
 */
async function wholeGraphOf(
	{ connection }: ReplayTarget,
	threadId: string,
	runId: string | undefined,
	found: CaseRecord,
	id: string,
	storeOf: StoreOfReplay | undefined,
): Promise<{
	final?: SampleRecord["nodes"][number];
	store?: SampleRecord["store"];
}> {
	const values = await Threads.state(connection, threadId)
		.then((state) => state.values)
		.catch(() => undefined);
	const store = caseStoreView(
		found,
		storeOf?.(id),
		{ thread_id: threadId, run_id: runId },
		// T128: a replay's store holds the seed alone, so its search outside it is said apart
		{ isReplay: true },
	);
	return {
		...(values === undefined
			? {}
			: {
					final: {
						node: found.graph,
						output: values,
						isFinalState: true as const,
					},
				}),
		...(store ? { store } : {}),
	};
}

/** A version's server gone from its port: where it was, whether its process lives, the last lines of its log. */
function serverGoneWords({ version, served }: ReplayTarget): string {
	const process = processIsAlive(served.pid)
		? `its process (PID ${served.pid}) still runs`
		: `its process (PID ${served.pid}) has exited`;
	let tail = "";
	try {
		if (served.log)
			tail = readFileSync(served.log, "utf8")
				.trimEnd()
				.split("\n")
				.slice(-LOG_LINES_SHOWN)
				.join("\n");
	} catch {}
	const log = served.log
		? `; its log: ${served.log}${tail ? `, ending:\n${tail}` : ""}`
		: "";
	return `${version.name}'s server at ${served.url} does not answer: nothing listens on port ${served.port}, ${process}${log}`;
}

/** The tasks pending in the subgraph the enclosing levels lead to, read down the top state's own subgraph states. */
function pendingWithin(
	top: ThreadState,
	levels: readonly CaseParent[],
): ThreadTask[] {
	let tasks = top.tasks;
	for (const { node } of levels)
		tasks = tasks.find((task) => task.name === node)?.state?.tasks ?? [];
	return tasks;
}

/** The run's captured calls once as many as the stream's are read, or none was captured, or the bound passed. */
async function settledCaptures(
	capturedOf: CapturedOfRun,
	runId: string,
	streamed: number,
): Promise<CapturedCallRecord[]> {
	const deadline = Date.now() + CAPTURE_SETTLE_MS;
	let captured = capturedOf(runId);
	while (
		captured.length &&
		captured.length < streamed &&
		Date.now() < deadline
	) {
		await new Promise((done) => setTimeout(done, 200));
		captured = capturedOf(runId);
	}
	return captured;
}

/** The records' store lines of a replay, the capture folders read first: what the version's server's hook just wrote. */
export function storeOfRecords(records: Records): StoreOfReplay {
	return (replay) => {
		try {
			Calls.captured.readProject(records);
		} catch {
			// a file the hook is writing, read half: what is stored so far is read
		}
		const entries = records.entries.ofReplay(replay);
		// a resend reuses the replay id: its view is its last attempt's root call alone (T111, review #1)
		const lastRoot = entries
			.filter(({ entry, root }) => entry === root)
			.sort((one, other) => one.startedAt.localeCompare(other.startedAt))
			.at(-1)?.root;
		return entries
			.filter(({ root }) => root === lastRoot)
			.flatMap(({ entry }) => records.entries.storeOps(entry))
			.sort((one, other) => one.seq - other.seq);
	};
}

/** The records' captured calls of a run, the capture folder read first: what the version's server just sent. */
export function capturedOfRecords(records: Records): CapturedOfRun {
	return (runId) => {
		try {
			Calls.captured.readProject(records);
		} catch {
			// a file the hook is writing, read half: what is stored so far is read
		}
		return records.captured.ofRun(runId);
	};
}
