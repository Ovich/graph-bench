// What a server's hook does now (capture-hook#D12, D29), from the project's files, the hook's own, and whether each process
// named there lives (`lib/process-alive.ts`): no process table, no listener asked (page-apart#D8).

import { NO_CALL_SINCE_START } from "@graph-bench/contracts";
import type { LangGraphJson } from "../../project/reading";
import { ProjectReading } from "../../project/reading";
import {
	type CaptureState,
	type captureDirElsewhereOf,
	captureStateOf,
	olderHookWords,
} from "./capture-state";
import { isCaptureNamed, namedHookBuild } from "./named-hook";

/**
 * The state of a server in the capture folder it is read from, only for graphs the project declares (D29); a hook still
 * writing elsewhere (a build before T15b) found by `elsewhereOf`, doctor's alone: it reads every project's folder.
 */
export function serverCaptureState(
	captureFolder: string,
	project: LangGraphJson,
	served: Array<{ graph_id: string; assistant_id: string }>,
	loadMark: ServerLoadMark,
	elsewhereOf?: typeof captureDirElsewhereOf,
	/** The line that restarts it on this build's hook, when its address is known. */
	restart?: string,
): CaptureState {
	const own = served.filter((graph) =>
		project.graphs.some((declared) => declared.id === graph.graph_id),
	);
	if (own.length === 0) return { kind: "off" };
	const state = captureStateOf(
		captureFolder,
		project.folder,
		own.map((graph) => graph.assistant_id),
	);
	const elsewhere = elsewhereOf?.(captureFolder, project.folder);
	// the hook writes its file at a server's first graph call: before it, its load mark says it is on (V3-2c: the env
	// file naming the capture says only that it is set)
	return {
		...(state.kind === "off"
			? beforeFirstCall(project, loadMark, restart)
			: withRestart(state, restart)),
		...(elsewhere ? { elsewhere } : {}),
	};
}

/** Whose servers, as the records say it: the checkout's folder, and the one folder every hook of the project writes. */
interface ServedProject {
	project: { folder: string; captureFolder: string };
}

/** The state of the server serving `graphIds`, in the folder the records name: off without a `langgraph.json`. */
export function stateOfServing(
	{ project }: ServedProject,
	assistantOf: (graphId: string) => string | undefined,
	graphIds: string[],
	{
		loadMark,
		restartOf,
	}: {
		loadMark?: ServerLoadMark;
		restartOf?: (config: LangGraphJson) => string;
	} = {},
): CaptureState {
	const config = ProjectReading.find(project.folder, { served: graphIds });
	if (!config) return { kind: "off" };
	const served = graphIds.flatMap((graphId) => {
		const assistantId = assistantOf(graphId);
		return assistantId
			? [{ graph_id: graphId, assistant_id: assistantId }]
			: [];
	});
	return serverCaptureState(
		project.captureFolder,
		config,
		served,
		loadMark,
		undefined,
		restartOf?.(config),
	);
}

/** Whether the hook is off now for a graph (field-019#D3): `off` does not depend on which assistant a call came from, so
 * the graph id stands for it. */
export const isHookOffFor = (
	records: ServedProject,
	graphId: string,
): boolean => stateOfServing(records, (id) => id, [graphId]).kind === "off";

const withRestart = (
	state: CaptureState,
	restart: string | undefined,
): CaptureState =>
	state.olderHook && restart
		? { ...state, olderHook: { ...state.olderHook, restart } }
		: state;

/**
 * What a server's own process left of the hook (`Capture.hooksOfServers`): the hook folder whose load mark it left, null
 * when its process was seen with none, undefined when its process can't be seen (no local listener found).
 */
export type ServerLoadMark = string | null | undefined;

const PROCESS_NOT_SEEN = "this server's process can't be seen";

const RESTART_WITH_VARIABLES = "restart it with the hook's variables set";

/**
 * V3-2c: a server with no capture file yet. Its load mark says on; with capture set and none, a Node hook of a build
 * that marks at load was never loaded; a Python hook marks at its first call when the env file sets the folder (`langgraph
 * dev --no-reload` reads it after the interpreter started), and a 0.2.x hook never marks: neither can be told.
 */
function beforeFirstCall(
	project: LangGraphJson,
	loadMark: ServerLoadMark,
	restart: string | undefined,
): CaptureState {
	if (typeof loadMark === "string") return { kind: "loaded" };
	if (!isCaptureNamed(project)) return { kind: "off" };
	if (namedHookBuild(project) === "older")
		return { kind: "cant-tell", reason: olderHookWords(restart) };
	if (loadMark === undefined)
		return { kind: "cant-tell", reason: PROCESS_NOT_SEEN };
	return project.language === "js"
		? { kind: "not-loaded" }
		: {
				kind: "cant-tell",
				reason: `${NO_CALL_SINCE_START}, and this server may not have loaded the hook: ${RESTART_WITH_VARIABLES}`,
			};
}
