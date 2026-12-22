// `gbench purge` on the captured calls (capture-hook#D14, #D24, D34d): the rows and the raw capture files they came from.
import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import type { Records } from "../records";
import { dropCallsFromCaptureFile } from "./capture-file-lines";
import {
	type CaptureFilesRemoval,
	type CaptureFilesScope,
	captureFilesByPid,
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

export interface CapturedRunsPurge {
	/** Captured calls deleted from the records. */
	calls: number;
	/** The capture files rewritten without those calls' lines. */
	rewritten: string[];
}

/**
 * The captured calls of some runs (field-017#D3, #D10): their rows, and their lines in the raw capture files, each
 * file rewritten in place without them and never deleted, so a file a process still writes stays valid. Synchronous
 * from the read of the rows to the rewrite: the instance's intake cannot run between.
 */
export function purgeCapturedOfRuns(
	records: Records,
	runIds: string[],
): CapturedRunsPurge {
	const held = records.captured.identifiersOfRuns(runIds);
	const calls = records.captured.removeOf({ assistantIds: [], runIds });
	const folder = records.project.captureFolder;
	const filesOfPid = captureFilesByPid(folder);
	const lineIdsByFile = new Map<string, Set<string>>();
	// a process's call is in one of its days' files: each is rewritten without the lines it holds
	for (const { id, pid } of held)
		for (const path of filesOfPid.get(pid) ?? []) {
			const file = basename(path);
			const lineIds = lineIdsByFile.get(file) ?? new Set<string>();
			// a record's id is `<line id>@<sent at ms>`, the hook's own id on each of its lines
			lineIds.add(id.slice(0, id.lastIndexOf("@")));
			lineIdsByFile.set(file, lineIds);
		}
	const rewritten: string[] = [];
	for (const [file, lineIds] of lineIdsByFile) {
		const path = join(folder, file);
		if (!existsSync(path)) continue;
		const settled = dropCallsFromCaptureFile(
			path,
			lineIds,
			records.captured.fileOffset(file),
		);
		if (settled === undefined) continue;
		records.captured.setFileOffset(file, settled);
		rewritten.push(file);
	}
	return { calls, rewritten };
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
