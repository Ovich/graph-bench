// `gbench run <graph> --input-file in.json --seed <file|run>` (CLI decision 10): a state the app has not reached, run on
// the bench's own hooked server of the original commit, its store a private one seeded from the file or from a kept
// run's seed (T7b's seed file, `metadata.gbench_replay`). Nothing is written into the project, nothing put into its store.
import { randomUUID } from "node:crypto";
import type { ReplaySeedFile } from "@graph-bench/contracts";
import { AgentServer, RunStream, Threads } from "@graph-bench/langgraph";
import { Calls } from "../calls";
import { Capture } from "../capture";
import {
	type Records,
	type RunRow,
	runIdsOf,
	SEEDED_STARTED_BY,
	seedTemplated,
} from "../records";
import {
	SEEDED_RUN_PREFIX,
	type VersionHook,
	Versions,
	type VersionsAt,
} from "../versions";
import { SEEDED_ROW_WAIT_MS, WAIT_POLL_MS } from "./consts";
import { captureThreadHistory, errorText } from "./state-capture";

/** One item as the file gives it; `key: null` names a namespace taken whole and empty. */
interface GivenItem {
	namespace: string[];
	key: string | null;
	value?: unknown;
}

/** `a string`, `an array`, `null`: what a JSON value is, as a refusal says it. */
const kindWordsOf = (value: unknown): string =>
	value === null
		? "null"
		: Array.isArray(value)
			? "an array"
			: typeof value === "object"
				? "an object"
				: `a ${typeof value}`;

/** What makes an item no `{ namespace, key, value }` at all, said with its form (V4-8); none for one of that shape. */
function shapeFaultOf(each: unknown): string | undefined {
	if (each === null || typeof each !== "object" || Array.isArray(each))
		return `it is ${kindWordsOf(each)}, not { "namespace": [..], "key": "..", "value": .. }`;
	const { namespace, key } = each as Record<string, unknown>;
	if (!Array.isArray(namespace))
		return `its namespace is ${kindWordsOf(namespace)}; give its parts as an array, ["documents", "u1"]`;
	const part = namespace.findIndex((each) => typeof each !== "string");
	if (part >= 0)
		return `its namespace part ${part + 1} is ${kindWordsOf(namespace[part])}; each part is a string`;
	if (!("key" in each))
		return 'it has no key; give it one, or "key": null for a namespace taken empty';
	if (typeof key !== "string" && key !== null)
		return `its key is ${kindWordsOf(key)}; give it a string, or "key": null for a namespace taken empty`;
	return undefined;
}

/** The only placeholders a seed file's namespace may hold: the run's own ids (T82). */
const RUN_ID_PLACEHOLDER = /^\{configurable\.(thread_id|run_id)\}$/;

/** What makes an item no store item, said with its form (T124); none for a sound one. LangGraph's store refuses a
 * namespace part with a period, an empty one and the root "langgraph", and takes a null value as a delete (m5). */
function itemFaultOf({
	namespace,
	key,
	...item
}: GivenItem): string | undefined {
	if (!namespace.length)
		return 'its namespace is empty; give it at least one part, ["documents", "u1"]';
	// a placeholder's own period is the run id it names, never a part of the namespace
	const dotted = namespace.find(
		(part) => part.includes(".") && !part.includes("{"),
	);
	if (dotted !== undefined)
		return `"${dotted}" holds a period, which LangGraph's store refuses in a namespace part; give its parts apart, [${dotted
			.split(".")
			.map((part) => JSON.stringify(part))
			.join(", ")}]`;
	if (namespace.includes(""))
		return 'its namespace holds an empty part, which LangGraph\'s store refuses; give each part a name, ["documents", "u1"]';
	if (namespace[0] === "langgraph")
		return 'its namespace starts with "langgraph", the root LangGraph\'s store keeps for itself; give it another, ["documents", "u1"]';
	if (key !== null && !("value" in item))
		return 'it has no value; give it one, or "key": null for a namespace taken empty';
	if (key !== null && item.value === null)
		return 'its value is null, which LangGraph\'s store takes as a delete; give it a value, or "key": null for a namespace taken empty';
	const placeholder = namespace.find(
		(part) => part.includes("{") && !RUN_ID_PLACEHOLDER.test(part),
	);
	if (placeholder)
		return `"${placeholder}" names no run id; a namespace part may be "{configurable.thread_id}" or "{configurable.run_id}"`;
	return undefined;
}

/** The seed a file gives: a JSON array of items, each namespace in it taken whole; why not, when it is not one. */
export function seedOfText(
	text: string,
	caseName: string,
): ReplaySeedFile | { refused: string } {
	let given: unknown;
	try {
		given = JSON.parse(text);
	} catch (error) {
		return { refused: `--seed is not JSON: ${(error as Error).message}` };
	}
	if (!Array.isArray(given))
		return {
			refused:
				'--seed holds a JSON array of { "namespace": [..], "key": "..", "value": .. }; "key": null for a namespace taken empty',
		};
	const faults = given.map(
		(each) => shapeFaultOf(each) ?? itemFaultOf(each as GivenItem),
	);
	const fault = faults.findIndex(Boolean);
	if (fault >= 0)
		return { refused: `--seed item ${fault + 1}: ${faults[fault]}` };
	const items = given as GivenItem[];
	const namespaces = new Set(
		items.map(({ namespace }) => JSON.stringify(namespace)),
	);
	return {
		case: caseName,
		namespaces: [...namespaces].map((each) => JSON.parse(each) as string[]),
		items: items.flatMap(({ key, value, ...item }) =>
			key === null ? [] : [{ ...item, key, value }],
		),
	};
}

/** The seed a kept run started on, its own thread and run id by their placeholders (T82); why not, when it kept none. */
export function seedOfRun(
	records: Records,
	run: RunRow,
	caseName: string,
): ReplaySeedFile | { refused: string } {
	const entry = records.entries.ofRun(run.runId);
	return entry
		? seedTemplated(
				{ case: caseName, ...records.entries.seedOf(entry) },
				runIdsOf(entry),
			)
		: {
				refused: `${run.graphId}/${run.name} kept no store: it ran without the capture hook`,
			};
}

/** How a seeded run ended (T83): its error when it failed, the bench server's log where its graph said why, its run. */
interface SeededRunEnd {
	error?: string;
	log?: string;
	/** The run the intake made of it, its end kept; none when no invoke line of it came in time. */
	run?: string;
}

/** Starts the graph on the original's hooked server, its store seeded, on the thread given (`--thread`, T82) or a new one;
 * the replay id it runs under. */
export async function startSeededRun(
	at: VersionsAt,
	graphId: string,
	input: unknown,
	seed: ReplaySeedFile,
	{
		hook = Capture.versionHook(),
		threadId: given,
		recursionLimit,
	}: {
		hook?: VersionHook;
		threadId?: string;
		/** T139: the kept run's own limit, when it is seeded from one that gave it. */
		recursionLimit?: number;
	} = {},
): Promise<{ id: string; threadId: string; ended: Promise<SeededRunEnd> }> {
	// the server stays while this run is on it, another checkout or line asking for its folder or not
	const over = Promise.withResolvers<void>();
	const served = await Versions.serve(at, "original", {
		hook,
		until: over.promise,
	});
	const sent = sendSeeded(at, served, graphId, input, seed, {
		...(given ? { given } : {}),
		...(recursionLimit ? { recursionLimit } : {}),
	});
	sent.then(({ ended }) => ended.finally(over.resolve)).catch(over.resolve);
	return sent;
}

/** The seeded run sent to the original's server, already up. */
async function sendSeeded(
	at: VersionsAt,
	served: Awaited<ReturnType<typeof Versions.serve>>,
	graphId: string,
	input: unknown,
	seed: ReplaySeedFile,
	{ given, recursionLimit }: { given?: string; recursionLimit?: number },
): Promise<{ id: string; threadId: string; ended: Promise<SeededRunEnd> }> {
	const connection = { url: served.url, headers: {} };
	const connected = await AgentServer.connect(served.url);
	if (!connected.ok)
		throw new Error(`the original's server does not answer (${connected.why})`);
	const graph = (await connected.graphs()).find(
		(each) => each.graph_id === graphId,
	);
	if (!graph) throw new Error(`the original serves no graph ${graphId}`);
	const id = `${SEEDED_RUN_PREFIX}${randomUUID()}`;
	Versions.writeSeedFile(at.records, id, seed);
	const { thread_id: threadId } = await Threads.create(
		connection,
		{ graph_id: graphId },
		given,
	);
	const startedAt = new Date().toISOString();
	const parts = RunStream.start(connection, threadId, {
		assistantId: graph.assistant_id,
		input,
		streamMode: ["updates"],
		streamSubgraphs: false,
		streamResumable: false,
		metadata: { gbench_replay: id },
		...(recursionLimit
			? { config: { configurable: {}, recursion_limit: recursionLimit } }
			: {}),
	});
	const ended = (async (): Promise<SeededRunEnd> => {
		let serverRunId: string | undefined;
		let error: string | undefined;
		try {
			for await (const part of parts) {
				if (part.event === "metadata")
					serverRunId ??= (part.data as { run_id?: string }).run_id;
				if (part.event === "error") error = errorText(part.data);
			}
		} catch (broke) {
			error = `its stream broke: ${(broke as Error).message}`;
		}
		const run = await keepSeededEnd(at.records, connection, {
			graphId,
			threadId,
			startedAt,
			serverRunId,
			error,
		});
		return {
			...(error ? { error } : {}),
			...(served.log ? { log: served.log } : {}),
			...(run ? { run } : {}),
		};
	})();
	return { id, threadId, ended };
}

/**
 * T83: a seeded run's end on the run the intake made of its invoke line: failed with its error or succeeded, ended now,
 * its checkpoints and final state read from its thread's history as any run's. Its name; none when no run came in time.
 */
async function keepSeededEnd(
	records: Records,
	server: { url: string; headers: Record<string, string> },
	end: {
		graphId: string;
		threadId: string;
		/** When the bench sent it: a thread given again (`--thread`) holds earlier seeded runs. */
		startedAt: string;
		serverRunId?: string;
		error?: string;
	},
): Promise<string | undefined> {
	const ofThread = () =>
		records.runs
			.list({ graphId: end.graphId, limit: 50 })
			.find(
				(run) =>
					run.threadId === end.threadId &&
					run.startedBy === SEEDED_STARTED_BY &&
					run.startedAt >= end.startedAt,
			);
	const until = Date.now() + SEEDED_ROW_WAIT_MS;
	let run = ofThread();
	while (!run && Date.now() < until) {
		await Bun.sleep(WAIT_POLL_MS);
		run = ofThread();
	}
	if (!run) return undefined;
	const now = () => new Date().toISOString();
	records.runs.update(run, {
		status: end.error ? "error" : "success",
		endedAt: now(),
		...(end.error ? { error: end.error } : {}),
	});
	// T105: a throw fails it at every level, its nested graphs' runs too: none is ever a case. The capture folder read
	// first, as the other ends of a run do: a nested invoke line written last is in (T111 R3)
	if (end.error)
		try {
			Calls.captured.readProject(records);
		} catch {
			// a file the hook is writing, read half: what is stored so far is read
		}
	for (const nested of end.error
		? records.entries.nestedRunsOf(run.runId)
		: []) {
		const held = records.runs.ofRunId(nested);
		if (held)
			records.runs.update(held, {
				status: "error",
				endedAt: now(),
				error: `its root ${end.graphId}/${run.name} failed: ${end.error}`,
			});
	}
	if (end.serverRunId)
		await captureThreadHistory(
			records,
			server,
			{ ...run, runId: end.serverRunId },
			now,
		).catch(() => {
			// the server gone since: the run's end is kept, its state not
		});
	return run.name;
}
