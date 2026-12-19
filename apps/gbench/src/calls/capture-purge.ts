// `gbench purge` on the captured calls (capture-hook#D14, #D24, D34d): the rows and the raw capture files they came from.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { type Records, Records as RecordsOf } from "../records";
import { dropCallsFromCaptureFile } from "./capture-file-lines";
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
	/** How many checkouts' capture folders they were deleted from. */
	checkouts: number;
}

function purged(
	records: Records,
	rows: () => number,
	scope: CaptureFilesScope,
	isGone: (pid: number) => boolean,
): CapturedPurge {
	const calls = rows();
	const files: CaptureFilesRemoval = { removed: [], kept: [] };
	let checkouts = 0;
	// the rows are the project's, the files they came from each checkout's
	for (const { project, captured } of RecordsOf.everyCheckout(records)) {
		const of = removeCaptureFiles(project.captureFolder, scope, isGone);
		for (const name of of.removed) captured.forgetFile(name);
		files.removed.push(...of.removed);
		files.kept.push(...of.kept);
		if (of.removed.length) checkouts++;
	}
	return { calls, files, checkouts };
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
	/** How many checkouts' capture folders they are in. */
	checkouts: number;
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
	const lineIdsByFile = new Map<string, Set<string>>();
	for (const { id, pid } of held) {
		const file = `${pid}.jsonl`;
		const lineIds = lineIdsByFile.get(file) ?? new Set<string>();
		// a record's id is `<line id>@<sent at ms>`, the hook's own id on each of its lines
		lineIds.add(id.slice(0, id.lastIndexOf("@")));
		lineIdsByFile.set(file, lineIds);
	}
	const rewritten: string[] = [];
	const folders = new Set<string>();
	for (const { project, captured } of RecordsOf.everyCheckout(records))
		for (const [file, lineIds] of lineIdsByFile) {
			const path = join(project.captureFolder, file);
			if (!existsSync(path)) continue;
			const settled = dropCallsFromCaptureFile(
				path,
				lineIds,
				captured.fileOffset(file),
			);
			captured.setFileOffset(file, settled);
			rewritten.push(file);
			folders.add(project.captureFolder);
		}
	return { calls, rewritten, checkouts: folders.size };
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
