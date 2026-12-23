// Before any spend (node-replay §3 replay `check`): the run holds what the graph's replay requires, the version serves the
// graph and its node, and the case's fields are in the version's state schema (else: drift, record again on it). Its
// server loads the store hook; a whole graph's case with a seed is refused where the hook can't take the store
// (store-capture §5, CLI decision 12).
import {
	AgentServer,
	type GraphSchemas,
	type ServerConnection,
} from "@graph-bench/langgraph";
import { Cases, enclosingOf } from "../cases";
import { valueAtPath } from "../lib/value-at-path";
import type { CaseRecord, VersionRecord } from "../records";
import {
	type Served,
	type VersionHook,
	Versions,
	type VersionsAt,
} from "../versions";
import { WARMING_PAUSE_MS } from "./consts";
import { ReplayEnded } from "./replay-ended";

/** Where a checked case is replayed: the version's served graph. */
export interface ReplayTarget {
	version: VersionRecord;
	served: Served;
	connection: ServerConnection;
	assistantId: string;
	/** The graph's own steps on this version. */
	steps: string[];
}

export async function checkReplay(
	at: VersionsAt,
	found: CaseRecord,
	versionName: string,
	{ hook, through }: { hook: VersionHook; through?: string },
): Promise<ReplayTarget> {
	const version = Versions.named(at, versionName);
	refuseMissingRequires(at, found);
	const served = await Versions.serve(at, versionName, { hook });
	const refusal =
		found.seed?.namespaces.length &&
		hook.refusalIn(Versions.servedFolderOf(at, versionName));
	if (refusal)
		throw new ReplayEnded({ kind: "refused" }, `${versionName}: ${refusal}`);
	const connection = { url: served.url, headers: {} };
	const read = serverReadsOf(versionName, served);
	// one request waited on: a JS server infers an Annotation graph's schemas in a new worker on each read until one
	// ends, so a short bound sent again stacked them, gigabytes on a client's workspace (T34)
	const checking = { ...connection, readLimitMs: served.readyLimitMs };
	const assistantId = await read("its graphs", () =>
		assistantOf(checking, found.graph, versionName),
	);
	const steps = await read("its graph's nodes", () =>
		stepsHolding(checking, assistantId, found, versionName, through),
	);
	await read("its state schema", () =>
		refuseDrift(checking, assistantId, found, versionName),
	);
	return { version, served, connection, assistantId, steps };
}

/**
 * The version's server read before any spend (SH-MJ1). A JS server answers `/ok` before its graphs are loaded, and
 * compiles a graph's drawing and its schemas on their first read, past a read's own bound, whether it was started now or
 * just before: a read that fails is tried again for the version's ready wait. What still fails
 * is refused with its cause and the version's log, never thrown past the verb.
 */
function serverReadsOf(versionName: string, served: Served) {
	const deadline = performance.now() + served.readyLimitMs;
	return async <T>(what: string, read: () => Promise<T>): Promise<T> => {
		for (;;) {
			try {
				return await read();
			} catch (error) {
				if (error instanceof ReplayEnded) throw error;
				if (performance.now() < deadline) {
					await Bun.sleep(WARMING_PAUSE_MS);
					continue;
				}
				// C3-3: the log of the server read, never what the version's record holds by then (another start's)
				const { log } = served;
				throw new ReplayEnded(
					{ kind: "refused" },
					`${versionName}'s server at ${served.url} failed reading ${what}: ${(error as Error).message}${log ? `; its log: ${log}` : ""}`,
				);
			}
		}
	};
}

function refuseMissingRequires(at: VersionsAt, found: CaseRecord): void {
	for (const path of Versions.replayRequires(at.folder, found.graph)) {
		const value = valueAtPath({ configurable: found.configurable }, path);
		if (value === undefined)
			throw new ReplayEnded(
				{ kind: "refused" },
				`${found.name}: recorded run lacks ${path} (replay.${found.graph}.requires)`,
			);
	}
}

/**
 * C3-3: the graphs read as one request waited on for the check's bound, never a connect's handshake of 1.5 s reads over
 * three hosts: its server was waited on by `Versions.serve` already, and a server whose loop is held by runs (an
 * earlier line's) or a bench held by its own work answers such reads late, which a short bound took for silence.
 */
async function assistantOf(
	connection: ServerConnection,
	graph: string,
	versionName: string,
): Promise<string> {
	// tried again while the server warms, then refused by serverReadsOf with its cause
	const graphs = await AgentServer.graphs(connection);
	const served = graphs.find((each) => each.graph_id === graph);
	if (!served)
		throw new ReplayEnded(
			{ kind: "refused" },
			`not replayable: ${versionName} serves no graph ${graph}; its graphs: ${graphs.map((each) => each.graph_id).join(", ")}`,
		);
	return served.assistant_id;
}

/**
 * The version's steps, once the node is among them (`<parent>:<node>` one subgraph down, `<parent>:<subgraph>` deeper), and a later step at the top:
 * refused where either is missing.
 */
async function stepsHolding(
	connection: ServerConnection,
	assistantId: string,
	found: CaseRecord,
	versionName: string,
	through: string | undefined,
): Promise<string[]> {
	const topIds = (await AgentServer.graph(connection, assistantId)).nodes.map(
		(each) => each.id,
	);
	// a whole graph's case runs every node of the graph (store-capture §3)
	if (Cases.isWholeGraph(found))
		return topIds.filter((id) => !id.startsWith("__"));
	const path = [...enclosingOf(found).map(({ node }) => node), found.node];
	const ids = found.parent
		? (
				await AgentServer.graph(connection, assistantId, { xray: true })
			).nodes.map((each) => each.id)
		: topIds;
	if (!isDrawn(ids, path))
		throw new ReplayEnded(
			{ kind: "refused" },
			`not replayable: ${versionName}'s ${found.graph} has no node ${path.slice(0, 2).join(":")}`,
		);
	if (through !== undefined && !topIds.includes(through))
		throw new ReplayEnded(
			{ kind: "refused" },
			`not replayable: ${versionName}'s ${found.graph} has no step ${through}; its steps: ${topIds.filter((id) => !id.startsWith("__")).join(", ")}`,
		);
	return topIds.filter((id) => !id.startsWith("__"));
}

/**
 * Whether a server's drawing holds a node, by its path of enclosing nodes: one subgraph level is drawn, so a deeper node
 * by the level that holds its subgraph; a subgraph whose insides are not drawn (a JS server draws none of one reached by
 * `Send`) by the subgraph's own node, its run then the replay's to try.
 */
export function isDrawn(
	ids: readonly string[],
	path: readonly string[],
): boolean {
	const [outer, inner] = path;
	if (inner === undefined) return outer !== undefined && ids.includes(outer);
	return (
		ids.includes(`${outer}:${inner}`) ||
		(ids.includes(outer ?? "") && !ids.some((id) => id.startsWith(`${outer}:`)))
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
	// each enclosing subgraph's state, and the node's own graph's, against that subgraph's schema
	const enclosing = enclosingOf(found);
	if (enclosing.length) {
		const inner = await AgentServer.subgraphSchemas(
			connection,
			assistantId,
		).catch(() => ({}) as Record<string, GraphSchemas>);
		for (const depth of enclosing.keys()) {
			const namespace = enclosing
				.slice(0, depth + 1)
				.map(({ node }) => node)
				.join("|");
			const schema = inner[namespace]?.state_schema;
			const below = enclosing[depth + 1];
			if (schema)
				checked.push({ values: below ? below.values : found.input, schema });
		}
	}
	for (const { values, schema } of checked) {
		const known = propertiesOf(schema);
		const field =
			known &&
			typeof values === "object" &&
			values !== null &&
			Object.keys(values).find((key) => !known.has(key));
		if (field)
			throw new ReplayEnded(
				{ kind: "refused" },
				`schema drift: ${found.name}'s field ${field} is not in ${versionName}'s ${found.graph} state; record the case again on ${versionName}`,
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
