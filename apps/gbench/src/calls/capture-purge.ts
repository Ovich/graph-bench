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
	removeCaptureFiles,
} from "./capture-files";

/** A running process's file of today, never rewritten nor removed by a purge (T60): its path, and how many purged calls'
 * lines stay in it, kept out of the records by the intake until the file goes. */
interface LeftLiveFile {
	path: string;
	calls: number;
}

export interface CapturedPurge {
	/** Captured calls deleted from the records. */
	calls: number;
	/** The capture files deleted, and those left with why (a running process's file of today aside: `leftLive`; an
	 * ended one holding other graphs' calls too: `rewritten`). */
	files: CaptureFilesRemoval;
	/** The ended processes' files rewritten without the purged calls' lines (T61). */
	rewritten: string[];
	leftLive: LeftLiveFile[];
}

/** A record's id is `<line id>@<sent at ms>`, the hook's own id on each of its lines. */
const lineIdOfRecord = (recordId: string) =>
	recordId.slice(0, recordId.lastIndexOf("@"));

/**
 * The purged calls whose lines a running process's last file holds (T60, which supersedes field-017#D10 for live files:
 * a rewrite raced the hook's append): their ids kept out of the records by the intake until the file goes.
 */
function keepOutOfLiveFiles(
	records: Records,
	purgedCalls: Array<{ id: string; pid: number }>,
	filesOfPid: Map<number, string[]>,
	isGone: (pid: number) => boolean,
): LeftLiveFile[] {
	const recordIdsByPid = new Map<number, string[]>();
	for (const { id, pid } of purgedCalls)
		recordIdsByPid.set(pid, [...(recordIdsByPid.get(pid) ?? []), id]);
	const leftLive: LeftLiveFile[] = [];
	for (const [pid, recordIds] of recordIdsByPid) {
		const path = filesOfPid.get(pid)?.at(-1);
		if (path === undefined || isGone(pid) || !existsSync(path)) continue;
		const inFile = callsHeldInCaptureFile(
			path,
			new Set(recordIds.map(lineIdOfRecord)),
		);
		const keptOut = recordIds.filter((id) => inFile.has(lineIdOfRecord(id)));
		if (keptOut.length === 0) continue;
		records.captured.keepOutOfFile(basename(path), keptOut);
		leftLive.push({ path, calls: keptOut.length });
	}
	return leftLive;
}

/**
 * The files a process has ended writing, rewritten without the purged calls' lines (field-017#D3; T61): no appender
 * races the rewrite, so no tombstone is needed. A running process's last file is never rewritten (T60). Their names.
 */
function rewriteEndedFiles(
	records: Records,
	purgedCalls: Array<{ id: string; pid: number }>,
	filesOfPid: Map<number, string[]>,
	isGone: (pid: number) => boolean,
): string[] {
	const lineIdsByPath = new Map<string, Set<string>>();
	// a process's call is in one of its days' files: each is looked through for it, but the one it still writes
	for (const { id, pid } of purgedCalls)
		for (const path of filesOfPid.get(pid) ?? []) {
			if (!isGone(pid) && filesOfPid.get(pid)?.at(-1) === path) continue;
			const lineIds = lineIdsByPath.get(path) ?? new Set<string>();
			lineIds.add(lineIdOfRecord(id));
			lineIdsByPath.set(path, lineIds);
		}
	const rewritten: string[] = [];
	for (const [path, lineIds] of lineIdsByPath) {
		if (!existsSync(path)) continue;
		const file = basename(path);
		const settled = dropCallsFromCaptureFile(
			path,
			lineIds,
			records.captured.fileOffset(file),
		);
		if (settled === undefined) continue;
		records.captured.setFileOffset(file, settled);
		rewritten.push(file);
	}
	return rewritten;
}

function purged(
	records: Records,
	of: { assistantIds: string[]; runIds: string[] } | undefined,
	scope: CaptureFilesScope,
	isGone: (pid: number) => boolean,
): CapturedPurge {
	const purgedCalls = records.captured.identifiersOf(of);
	const calls =
		of === undefined
			? records.captured.removeAll()
			: records.captured.removeOf(of);
	const folder = records.project.captureFolder;
	const files = removeCaptureFiles(folder, scope, isGone);
	for (const name of files.removed) records.captured.forgetFile(name);
	const filesOfPid = captureFilesByPid(folder);
	const leftLive = keepOutOfLiveFiles(records, purgedCalls, filesOfPid, isGone);
	const rewritten = rewriteEndedFiles(records, purgedCalls, filesOfPid, isGone);
	const saidApart = new Set([
		...leftLive.map(({ path }) => basename(path)),
		...rewritten,
	]);
	return {
		calls,
		files: {
			...files,
			kept: files.kept.filter(({ name }) => !saidApart.has(name)),
		},
		rewritten,
		leftLive,
	};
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
	return purged(records, of, { kind: "graph", ...of }, isGone);
}

type CapturedRunsPurge = Omit<CapturedPurge, "files">;

/**
 * The captured calls of some runs (field-017#D3, #D10): their rows, and their lines in the raw capture files. A file a
 * process has ended writing is rewritten without them; a running process's last file is never rewritten (T60).
 * Synchronous from the read of the rows on: the instance's intake cannot run between.
 */
export function purgeCapturedOfRuns(
	records: Records,
	runIds: string[],
	isGone: (pid: number) => boolean = pidIsGone,
): CapturedRunsPurge {
	const held = records.captured.identifiersOf({ assistantIds: [], runIds });
	const calls = records.captured.removeOf({ assistantIds: [], runIds });
	const filesOfPid = captureFilesByPid(records.project.captureFolder);
	const leftLive = keepOutOfLiveFiles(records, held, filesOfPid, isGone);
	const rewritten = rewriteEndedFiles(records, held, filesOfPid, isGone);
	return { calls, rewritten, leftLive };
}

/** Every captured call of the folder. */
export function purgeCapturedAll(
	records: Records,
	isGone: (pid: number) => boolean = pidIsGone,
): CapturedPurge {
	return purged(records, undefined, { kind: "every-file" }, isGone);
}
