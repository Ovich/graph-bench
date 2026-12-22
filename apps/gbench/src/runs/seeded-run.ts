// `gbench run <graph> --input-file in.json --seed <file|run>` (CLI decision 10): a state the app has not reached, run on
// the bench's own hooked server of the original commit, its store a private one seeded from the file or from a kept
// run's seed (T7b's seed file, `metadata.gbench_replay`). Nothing is written into the project, nothing put into its store.
import { randomUUID } from "node:crypto";
import type { ReplaySeedFile } from "@graph-bench/contracts";
import { AgentServer, RunStream, Threads } from "@graph-bench/langgraph";
import { Capture } from "../capture";
import type { Records, RunRow } from "../records";
import {
	SEEDED_RUN_PREFIX,
	type VersionHook,
	Versions,
	type VersionsAt,
} from "../versions";

/** One item as the file gives it; `key: null` names a namespace taken whole and empty. */
interface GivenItem {
	namespace: string[];
	key: string | null;
	value?: unknown;
}

const isGivenItem = (each: unknown): each is GivenItem => {
	const { namespace, key } = (each ?? {}) as GivenItem;
	return (
		Array.isArray(namespace) &&
		namespace.every((part) => typeof part === "string") &&
		(typeof key === "string" || key === null)
	);
};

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
	if (!Array.isArray(given) || !given.every(isGivenItem))
		return {
			refused:
				'--seed holds a JSON array of { "namespace": [..], "key": "..", "value": .. }; "key": null for a namespace taken empty',
		};
	const namespaces = new Set(
		given.map(({ namespace }) => JSON.stringify(namespace)),
	);
	return {
		case: caseName,
		namespaces: [...namespaces].map((each) => JSON.parse(each) as string[]),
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
	return entry
		? { case: caseName, ...records.entries.seedOf(entry) }
		: {
				refused: `${run.graphId}/${run.name} kept no store: it ran without the capture hook`,
			};
}

/** Starts the graph on the original's hooked server, its store seeded; the replay id it runs under. */
export async function startSeededRun(
	at: VersionsAt,
	graphId: string,
	input: unknown,
	seed: ReplaySeedFile,
	hook: VersionHook = Capture.versionHook(),
): Promise<{ id: string; threadId: string; ended: Promise<void> }> {
	const served = await Versions.serve(at, "original", { hook });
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
