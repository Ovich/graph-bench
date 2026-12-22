// `gbench purge` on the captured calls (capture-hook#D14, #D24, D34d): the rows and the raw capture files they came from.
import { existsSync } from "node:fs";
import { basename } from "node:path";
import type { Records } from "../records";
import {
	callsHeldInCaptureFile,
	dropCallsFromCaptureFile,
} from "./capture-file-lines";
import {
	type CaptureFilesRemoval,
	type CaptureFilesScope,
	captureFilesByPid,
	pidIsGone,
	pidOfCaptureFile,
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
	/** A running process's file of today, never rewritten (T60): the path, and how many purged calls' lines stay in it. */
	leftLive: { path: string; calls: number }[];
}

/** A record's id is `<line id>@<sent at ms>`, the hook's own id on each of its lines. */
const lineIdOfRecord = (recordId: string) =>
	recordId.slice(0, recordId.lastIndexOf("@"));

/**
 * The captured calls of some runs (field-017#D3, #D10): their rows, and their lines in the raw capture files. A file a
 * process has ended writing is rewritten without them; a running process's last file is never rewritten (T60, which
 * supersedes field-017#D10 for live files: the rewrite raced the hook's append), its purged calls kept out of the
 * records by the intake until the file goes. Synchronous from the read of the rows on: the instance's intake cannot
 * run between.
 */
export function purgeCapturedOfRuns(
	records: Records,
	runIds: string[],
	isGone: (pid: number) => boolean = pidIsGone,
): CapturedRunsPurge {
	const held = records.captured.identifiersOfRuns(runIds);
	const calls = records.captured.removeOf({ assistantIds: [], runIds });
	const filesOfPid = captureFilesByPid(records.project.captureFolder);
	const recordIdsByPath = new Map<string, string[]>();
	// a process's call is in one of its days' files: each is looked through for it
	for (const { id, pid } of held)
		for (const path of filesOfPid.get(pid) ?? [])
			recordIdsByPath.set(path, [...(recordIdsByPath.get(path) ?? []), id]);
	const result: CapturedRunsPurge = { calls, rewritten: [], leftLive: [] };
	for (const [path, recordIds] of recordIdsByPath) {
		if (!existsSync(path)) continue;
		const file = basename(path);
		const pid = pidOfCaptureFile(path);
		const lineIds = new Set(recordIds.map(lineIdOfRecord));
		if (!isGone(pid) && filesOfPid.get(pid)?.at(-1) === path) {
			const inFile = callsHeldInCaptureFile(path, lineIds);
			const keptOut = recordIds.filter((id) => inFile.has(lineIdOfRecord(id)));
			if (keptOut.length === 0) continue;
			records.captured.keepOutOfFile(file, keptOut);
			result.leftLive.push({ path, calls: keptOut.length });
			continue;
		}
		const settled = dropCallsFromCaptureFile(
			path,
			lineIds,
			records.captured.fileOffset(file),
		);
		if (settled === undefined) continue;
		records.captured.setFileOffset(file, settled);
		result.rewritten.push(file);
	}
	return result;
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
