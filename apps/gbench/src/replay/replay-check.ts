// Before any spend (node-replay §3 replay `check`): the run holds what the graph's replay requires, the version serves the
// graph and its node, and the case's fields are in the version's state schema (else: drift, record again on it).
import { AgentServer, type ServerConnection } from "@graph-bench/langgraph";
import { gbenchLine } from "../lib/command-lines";
import { valueAtPath } from "../lib/value-at-path";
import type { CaseRecord, VersionRecord } from "../records";
import { type Served, Versions, type VersionsAt } from "../versions";
import { WARMING_PAUSE_MS } from "./consts";
import { ReplayRefused } from "./replay-refused";

/** Where a checked case is replayed: the version's served graph. */
export interface ReplayTarget {
	version: VersionRecord;
	served: Served;
	connection: ServerConnection;
	assistantId: string;
}

export async function checkReplay(
	at: VersionsAt,
	found: CaseRecord,
	versionName: string,
	{ through, readyLimitS }: { through?: string; readyLimitS?: number },
): Promise<ReplayTarget> {
	const version = Versions.named(at, versionName);
	refuseMissingRequires(at, found);
	const served = await Versions.serve(
		at,
		versionName,
		readyLimitS ? { readyLimitS } : {},
	);
	const connection = { url: served.url, headers: {} };
	const read = serverReadsOf(at, versionName, served, through);
	const assistantId = await read("its graphs", () =>
		assistantOf(connection, found.graph, versionName),
	);
	await read("its graph's nodes", () =>
		refuseMissingNodes(connection, assistantId, found, versionName, through),
	);
	await read("its state schema", () =>
		refuseDrift(connection, assistantId, found, versionName),
	);
	return { version, served, connection, assistantId };
}

/**
 * The version's server read before any spend (SH-MJ1). One just started answers `/ok` before its graphs are loaded (a JS
 * one compiles a graph on its first read, past a read's own bound), so a read that fails is tried again for what is left
 * of the version's ready wait; a server reused is read once. What still fails is refused with its cause and the
 * version's log, never thrown past the verb.
 */
function serverReadsOf(
	at: VersionsAt,
	versionName: string,
	served: Served,
	through: string | undefined,
) {
	const deadline =
		performance.now() +
		(served.reused ? 0 : served.readyLimitMs - served.readyMs);
	return async <T>(what: string, read: () => Promise<T>): Promise<T> => {
		for (;;) {
			try {
				return await read();
			} catch (error) {
				if (error instanceof ReplayRefused) throw error;
				if (performance.now() < deadline) {
					await Bun.sleep(WARMING_PAUSE_MS);
					continue;
				}
				const log = Versions.named(at, versionName).log;
				throw new ReplayRefused(
					`${versionName}'s server at ${served.url} failed reading ${what}: ${(error as Error).message}${log ? `; its log: ${log}` : ""}`,
					[
						gbenchLine(
							"replay",
							"<case>",
							"--version",
							versionName,
							...(through ? ["--through", through] : []),
							"--for",
							String(Math.round((served.readyLimitMs * 2) / 1000)),
						),
					],
				);
			}
		}
	};
}

function refuseMissingRequires(at: VersionsAt, found: CaseRecord): void {
	for (const path of Versions.replayRequires(at.folder, found.graph)) {
		const value = valueAtPath({ configurable: found.configurable }, path);
		if (value === undefined)
			throw new ReplayRefused(
				`${found.name}: recorded run lacks ${path} (replay.${found.graph}.requires)`,
				[
					`record ${found.graph} again with ${path} in its config, then gbench lab --from-runs ${found.graph} --node ${found.node} --tag ${found.tag}`,
				],
			);
	}
}

async function assistantOf(
	connection: ServerConnection,
	graph: string,
	versionName: string,
): Promise<string> {
	const connected = await AgentServer.connect(connection.url);
	// tried again while the server warms, then refused by serverReadsOf with this cause
	if (!connected.ok) throw new Error(`it does not answer (${connected.why})`);
	const graphs = await connected.graphs();
	const served = graphs.find((each) => each.graph_id === graph);
	if (!served)
		throw new ReplayRefused(
			`not replayable: ${versionName} serves no graph ${graph}; its graphs: ${graphs.map((each) => each.graph_id).join(", ")}`,
			["gbench version list"],
		);
	return served.assistant_id;
}

/** The node in the version's graph (`<parent>:<node>` one subgraph down); `--through` a top-level node. */
async function refuseMissingNodes(
	connection: ServerConnection,
	assistantId: string,
	found: CaseRecord,
	versionName: string,
	through: string | undefined,
): Promise<void> {
	const topIds = (await AgentServer.graph(connection, assistantId)).nodes.map(
		(each) => each.id,
	);
	const nodeId = found.parent
		? `${found.parent.node}:${found.node}`
		: found.node;
	const ids = found.parent
		? (
				await AgentServer.graph(connection, assistantId, { xray: true })
			).nodes.map((each) => each.id)
		: topIds;
	if (!ids.includes(nodeId))
		throw new ReplayRefused(
			`not replayable: ${versionName}'s ${found.graph} has no node ${nodeId}`,
			["gbench version list"],
		);
	if (through !== undefined && !topIds.includes(through))
		throw new ReplayRefused(
			`--through ${through}: no top-level node of that name in ${versionName}'s ${found.graph}; its nodes: ${topIds.filter((id) => !id.startsWith("__")).join(", ")}`,
			[gbenchLine("replay", found.name, "--version", versionName)],
		);
}

/** A field of the case not in the version's state schema: drift, named. A schema of no known shape is not checked. */
async function refuseDrift(
	connection: ServerConnection,
	assistantId: string,
	found: CaseRecord,
	versionName: string,
): Promise<void> {
	const top = await AgentServer.schemas(connection, assistantId);
	const checked: { values: unknown; schema: unknown }[] = [
		{
			values: found.parent ? found.parent.values : found.input,
			schema: top.state_schema,
		},
	];
	if (found.parent) {
		const inner = await AgentServer.subgraphSchemas(
			connection,
			assistantId,
			found.parent.node,
		).catch(() => ({}));
		const schema = Object.values(inner)[0]?.state_schema;
		if (schema) checked.push({ values: found.input, schema });
	}
	for (const { values, schema } of checked) {
		const known = propertiesOf(schema);
		const field =
			known &&
			typeof values === "object" &&
			values !== null &&
			Object.keys(values).find((key) => !known.has(key));
		if (field)
			throw new ReplayRefused(
				`schema drift: ${found.name}'s field ${field} is not in ${versionName}'s ${found.graph} state; record the case again on ${versionName}`,
				[
					`serve ${versionName}, run ${found.graph} on it, then gbench lab --from-runs ${found.graph} --node ${found.node} --tag ${found.tag}`,
				],
			);
	}
}

function propertiesOf(schema: unknown): Set<string> | undefined {
	const properties = (schema as { properties?: unknown } | undefined)
		?.properties;
	return typeof properties === "object" && properties !== null
		? new Set(Object.keys(properties))
		: undefined;
}
