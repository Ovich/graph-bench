// `gbench run <graph> --input-file in.json --seed <file|run>` (CLI decision 10): a state the app has not reached, run on
// the bench's own hooked server of the original commit, its store a private one seeded from the file or from a kept
// run's seed (T7b's seed file, `metadata.gbench_replay`). Nothing is written into the project, nothing put into its store.
import { randomUUID } from "node:crypto";
import type { ReplaySeedFile } from "@graph-bench/contracts";
import { AgentServer, RunStream, Threads } from "@graph-bench/langgraph";
import { Capture } from "../capture";
import type { Records, RunRow } from "../records";
import { Versions, type VersionsAt } from "../versions";

/** The replay id a seeded run goes by: its invoke is the intake's to keep as an entry, never a replay's sample. */
export const SEEDED_RUN_PREFIX = "seeded-run:";

/** One item as the file gives it; `key: null` names a namespace taken whole and empty. */
interface GivenItem {
	namespace: string[];
	key: string | null;
	value?: unknown;
	created_at?: string;
	updated_at?: string;
}

const isNamespace = (value: unknown): value is string[] =>
	Array.isArray(value) && value.every((part) => typeof part === "string");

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
	const isItem = (each: unknown): each is GivenItem =>
		isNamespace((each as GivenItem)?.namespace) &&
		(typeof (each as GivenItem).key === "string" ||
			(each as GivenItem).key === null);
	if (!Array.isArray(given) || !given.every(isItem))
		return {
			refused:
				'--seed holds a JSON array of { "namespace": [..], "key": "..", "value": .. }; "key": null for a namespace taken empty',
		};
	const namespaces = [
		...new Set(given.map(({ namespace }) => JSON.stringify(namespace))),
	].map((each) => JSON.parse(each) as string[]);
	return {
		case: caseName,
		namespaces,
		items: given.flatMap(({ key, value, ...item }) =>
			key === null ? [] : [{ ...item, key, value }],
		),
	};
}

/** The seed a kept run started on; why not, when it kept none. */
export function seedOfRun(
	records: Records,
	run: RunRow,
	caseName: string,
): ReplaySeedFile | { refused: string } {
	const entry = records.entries.ofRun(run.runId);
	if (!entry)
		return {
			refused: `${run.graphId}/${run.name} kept no store: it ran without the capture hook`,
		};
	const { namespaces, subtrees, items } = records.entries.seedOf(entry);
	return { case: caseName, namespaces, subtrees, items };
}

/** Starts the graph on the original's hooked server, its store seeded; the replay id it runs under. */
export async function startSeededRun(
	at: VersionsAt,
	graphId: string,
	input: unknown,
	seed: ReplaySeedFile,
): Promise<{ id: string; threadId: string; ended: Promise<void> }> {
	const served = await Versions.serve(at, "original", {
		hook: Capture.versionHook(),
	});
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
	const { thread_id: threadId } = await Threads.create(connection, {
		graph_id: graphId,
	});
	const parts = RunStream.start(connection, threadId, {
		assistantId: graph.assistant_id,
		input,
		streamMode: ["updates"],
		streamSubgraphs: false,
		streamResumable: false,
		metadata: { gbench_replay: id },
	});
	const ended = (async () => {
		for await (const _ of parts);
	})();
	return { id, threadId, ended };
}
