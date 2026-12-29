// One look at a version before any spend, whatever the number of its cases (runs-cases-waves#D10): the runs hold what the
// graph's replay requires, and the version serves the graph and its steps, one gone being refused: LangGraph would skip it
// without an error. A state field the cases hold and the version lacks is said, never refused. Its server loads the store
// hook; cases with a seed are refused where the hook can't take the store (store-capture §5, CLI decision 12).
import {
	AgentServer,
	type GraphSchemas,
	type ServerConnection,
	ServerRefused,
} from "@graph-bench/langgraph";
import { Cases, enclosingOf } from "../cases";
import { valueAtPath } from "../lib/value-at-path";
import type { CaseRecord, VersionRecord } from "../records";
import {
	answeredErrorIn,
	logSizeOf,
	type Served,
	type VersionHook,
	VersionServerEnded,
	Versions,
	type VersionsAt,
} from "../versions";
import { FAILING_ANSWERS, WARMING_PAUSE_MS } from "./consts";
import { ReplayEnded } from "./replay-ended";

/** Where a version's cases are replayed: its served graph. */
export interface ReplayTarget {
	version: VersionRecord;
	served: Served;
	connection: ServerConnection;
	assistantId: string;
	/** The graph's own steps on this version. */
	steps: string[];
}

export async function checkVersion(
	at: VersionsAt,
	versionName: string,
	cases: readonly CaseRecord[],
	{
		hook,
		through,
		left,
	}: { hook: VersionHook; through?: string; left?: Promise<unknown> },
): Promise<ReplayTarget> {
	const version = Versions.named(at, versionName);
	for (const found of cases) refuseMissingRequires(at, found);
	const served = await Versions.serve(at, versionName, {
		hook,
		...(left ? { left } : {}),
	});
	const refusal =
		cases.some(({ seed }) => seed?.namespaces.length) &&
		hook.refusalIn(Versions.servedFolderOf(at, versionName));
	if (refusal)
		throw new ReplayEnded({ kind: "refused" }, `${versionName}: ${refusal}`);
	const connection = { url: served.url, headers: {} };
	const read = serverReadsOf(versionName, served);
	// one request waited on: a JS server infers an Annotation graph's schemas in a new worker on each read until one
	// ends, so a short bound sent again stacked them, gigabytes on a client's workspace (T34)
	const checking = { ...connection, readLimitMs: served.readyLimitMs };
	// an experiment's cases are one graph's
	const [{ graph }] = cases as [CaseRecord];
	const assistantId = await read("its graphs", () =>
		assistantOf(checking, graph, versionName),
	);
	const steps = await read("its graph's steps", () =>
		stepsHolding(checking, assistantId, cases, versionName, through),
	);
	const lacking = await read("its state schema", () =>
		fieldsLacking(checking, assistantId, cases),
	);
	if (lacking.length) {
		const said = `${versionName}'s ${graph} has no state field ${lacking.join(", ")}, which its cases hold: replayed without`;
		at.notes?.push(said);
		at.say?.(said);
	}
	return { version, served, connection, assistantId, steps };
}

/**
 * The version's server read before any spend (SH-MJ1). A JS server answers `/ok` before its graphs are loaded, and
 * compiles a graph's drawing and its schemas on their first read, past a read's own bound, whether it was started now or
 * just before: a read that fails is tried again for the version's ready wait. What still fails
 * is refused with its cause and the version's log, never thrown past the verb. A read answered 500 time after time is no
 * warming: the version's code can't be read, said at once with the error its log gives, unless what it lacked was time.
 */
function serverReadsOf(versionName: string, served: Served) {
	const deadline = performance.now() + served.readyLimitMs;
	// C3-3: the log of the server read, never what the version's record holds by then (another start's)
	const { log } = served;
	const logged = logSizeOf(log);
	const itsLog = log ? `; its log: ${log}` : "";
	return async <T>(what: string, read: () => Promise<T>): Promise<T> => {
		for (let failing = 0; ; ) {
			try {
				return await read();
			} catch (error) {
				if (error instanceof ReplayEnded) throw error;
				failing =
					error instanceof ServerRefused && error.status === 500
						? failing + 1
						: 0;
				const cause = failing ? answeredErrorIn(log, logged) : undefined;
				if (failing >= FAILING_ANSWERS && !LACKS_TIME.test(cause ?? ""))
					throw new VersionServerEnded(
						versionName,
						`${versionName} not ready: its server answers, but fails reading ${what}: ${cause ?? (error as Error).message}${itsLog}`,
					);
				if (performance.now() < deadline) {
					await Bun.sleep(WARMING_PAUSE_MS);
					continue;
				}
				throw new ReplayEnded(
					{ kind: "refused" },
					`${versionName}'s server at ${served.url} failed reading ${what}: ${cause ?? (error as Error).message}${itsLog}`,
				);
			}
		}
	};
}

/** LangGraph's JS server gives a graph's schemas 30 s, on a large workspace too few at first: slow, not failing. */
const LACKS_TIME = /\btimed out\b/i;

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
 * The version's steps, once every case's node is among them (`<parent>:<node>` one subgraph down, `<parent>:<subgraph>`
 * deeper), and a later step at the top: refused where one is missing.
 */
async function stepsHolding(
	connection: ServerConnection,
	assistantId: string,
	cases: readonly CaseRecord[],
	versionName: string,
	through: string | undefined,
): Promise<string[]> {
	const topIds = (await AgentServer.graph(connection, assistantId)).nodes.map(
		(each) => each.id,
	);
	const topSteps = topIds.filter((id) => !id.startsWith("__"));
	// a whole graph's case runs every node of the graph (store-capture §3)
	const ofStep = cases.filter((found) => !Cases.isWholeGraph(found));
	if (!ofStep.length) return topSteps;
	const insideIds = ofStep.some(({ parent }) => parent)
		? (
				await AgentServer.graph(connection, assistantId, { xray: true })
			).nodes.map((each) => each.id)
		: [];
	for (const found of ofStep) {
		const path = [...enclosingOf(found).map(({ node }) => node), found.node];
		if (!isDrawn(found.parent ? insideIds : topIds, path))
			throw new ReplayEnded(
				{ kind: "refused", stepGoneFrom: versionName },
				`not replayable: ${versionName}'s ${found.graph} has no step ${path.slice(0, 2).join(":")}; its steps: ${topSteps.join(", ")}`,
			);
	}
	if (through !== undefined && !topIds.includes(through))
		throw new ReplayEnded(
			{ kind: "refused", stepGoneFrom: versionName },
			`not replayable: ${versionName}'s ${cases[0]?.graph} has no step ${through}; its steps: ${topSteps.join(", ")}`,
		);
	return topSteps;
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

/** The fields the cases hold and the version's schemas lack, each once: a step's of its state, a whole graph's of its input. A schema of no known shape is not checked. */
async function fieldsLacking(
	connection: ServerConnection,
	assistantId: string,
	cases: readonly CaseRecord[],
): Promise<string[]> {
	const top = await AgentServer.schemas(connection, assistantId);
	const inner = cases.some((found) => enclosingOf(found).length)
		? await AgentServer.subgraphSchemas(connection, assistantId).catch(
				() => ({}) as Record<string, GraphSchemas>,
			)
		: {};
	const lacking = cases.flatMap((found) => {
		// each enclosing subgraph's state, and the node's own graph's, against that subgraph's schema
		const enclosing = enclosingOf(found);
		const held = [
			Cases.isWholeGraph(found)
				? { values: found.input, schema: top.input_schema }
				: {
						values: found.parent?.values ?? found.input,
						schema: top.state_schema,
					},
			...enclosing.map((_, depth) => ({
				values: enclosing[depth + 1]?.values ?? found.input,
				schema:
					inner[
						enclosing
							.slice(0, depth + 1)
							.map(({ node }) => node)
							.join("|")
					]?.state_schema,
			})),
		];
		return held.flatMap(({ values, schema }) => {
			const known = propertiesOf(schema);
			return known && typeof values === "object" && values !== null
				? Object.keys(values).filter((key) => !known.has(key))
				: [];
		});
	});
	return [...new Set(lacking)];
}

function propertiesOf(schema: unknown): Set<string> | undefined {
	const properties = (schema as { properties?: unknown } | undefined)
		?.properties;
	return typeof properties === "object" && properties !== null
		? new Set(Object.keys(properties))
		: undefined;
}
