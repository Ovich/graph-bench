// `gbench purge` on the captured calls (capture-hook#D14, #D24, D34d): the rows and the raw capture files they came from.
import type { Records } from "../records";
import {
	type CaptureFilesRemoval,
	type CaptureFilesScope,
	pidIsGone,
	removeCaptureFiles,
} from "./capture-files";

export interface CapturedPurge {
	/** Captured calls deleted from the records. */
	calls: number;
	/** The capture files deleted, and those left with why. */
	files: CaptureFilesRemoval;
}

function purged(
	records: Records,
	rows: () => number,
	scope: CaptureFilesScope,
	isGone: (pid: number) => boolean,
): CapturedPurge {
	const calls = rows();
	const files = removeCaptureFiles(
		records.project.captureFolder,
		scope,
		isGone,
	);
	for (const name of files.removed) records.captured.forgetFile(name);
	return { calls, files };
}

/** The graph's captured calls: those of its assistants, and those of every run the bench holds for it. */
export function purgeCapturedOfGraph(
	records: Records,
	graph: { graphId: string; assistantIds: string[] },
	isGone: (pid: number) => boolean = pidIsGone,
): CapturedPurge {
	const runIds = records.runs
		.list({ graphId: graph.graphId, limit: Number.MAX_SAFE_INTEGER })
		.map((run) => run.runId);
	const of = { assistantIds: graph.assistantIds, runIds };
	return purged(
		records,
		() => records.captured.removeOf(of),
		{ kind: "graph", ...of },
		isGone,
	);
}

/** Every captured call of the folder. */
export function purgeCapturedAll(
	records: Records,
	isGone: (pid: number) => boolean = pidIsGone,
): CapturedPurge {
	return purged(
		records,
		() => records.captured.removeAll(),
		{ kind: "every-file" },
		isGone,
	);
}
