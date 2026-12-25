// `gbench purge` on the captured calls (capture-hook#D14, #D24, D34d): the rows and the raw capture files they came from.
import { existsSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import type {
	PurgedCalls,
	Records,
	StorePurge,
	StorePurgeScope,
} from "../records";
import {
	callsHeldInCaptureFile,
	dropCallsFromCaptureFile,
	dropStoreLinesFromCaptureFile,
	itemHashesInCaptureFile,
	storeEntriesHeldInCaptureFile,
} from "./capture-file-lines";
import {
	type CaptureFilesRemoval,
	type CaptureFilesScope,
	captureFilesIn,
	pidIsGone,
	pidOfCaptureFile,
	removeCaptureFiles,
} from "./capture-files";

/** A running process's file of today, never rewritten nor removed by a purge (T60): its path, and how many purged calls'
 * lines stay in it, kept out of the records by the intake until the file goes. */
interface LeftLiveFile {
	path: string;
	calls: number;
}

export interface CapturedPurge {
	/** The store rows that went with them, and those kept for a case or a sample (T95). */
	store: StoreFilesPurge;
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
 * Every capture file by the pid it is named for, the version servers' too (V1-48: a seeded run's calls are in theirs),
 * as names under the capture folder, the intake's keys; a process's days oldest first, folder by folder.
 */
function captureFileNamesByPid(folder: string): Map<number, string[]> {
	const byPid = new Map<number, string[]>();
	for (const name of captureFilesIn(folder)) {
		const pid = pidOfCaptureFile(name);
		if (Number.isInteger(pid))
			byPid.set(pid, [...(byPid.get(pid) ?? []), name]);
	}
	return byPid;
}

/** The files a process still writes: of its files in each folder, the last. */
const lastFilesOf = (names: string[]): Set<string> =>
	new Set(
		names.filter((name, at) =>
			names.slice(at + 1).every((later) => dirname(later) !== dirname(name)),
		),
	);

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
	const folder = records.project.captureFolder;
	const recordIdsByPid = new Map<number, string[]>();
	for (const { id, pid } of purgedCalls)
		recordIdsByPid.set(pid, [...(recordIdsByPid.get(pid) ?? []), id]);
	const leftLive: LeftLiveFile[] = [];
	for (const [pid, recordIds] of recordIdsByPid) {
		if (isGone(pid)) continue;
		for (const name of lastFilesOf(filesOfPid.get(pid) ?? [])) {
			const path = join(folder, name);
			if (!existsSync(path)) continue;
			const inFile = callsHeldInCaptureFile(
				path,
				new Set(recordIds.map(lineIdOfRecord)),
			);
			const keptOut = recordIds.filter((id) => inFile.has(lineIdOfRecord(id)));
			if (keptOut.length === 0) continue;
			records.captured.keepOutOfFile(name, keptOut);
			leftLive.push({ path, calls: keptOut.length });
		}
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
	const folder = records.project.captureFolder;
	const lineIdsByName = new Map<string, Set<string>>();
	// a process's call is in one of its days' files: each is looked through for it, but the one it still writes
	for (const { id, pid } of purgedCalls) {
		const names = filesOfPid.get(pid) ?? [];
		const written = isGone(pid) ? new Set<string>() : lastFilesOf(names);
		for (const name of names) {
			if (written.has(name)) continue;
			const lineIds = lineIdsByName.get(name) ?? new Set<string>();
			lineIds.add(lineIdOfRecord(id));
			lineIdsByName.set(name, lineIds);
		}
	}
	const rewritten: string[] = [];
	for (const [file, lineIds] of lineIdsByName) {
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
	return rewritten;
}

function purged(
	records: Records,
	of: PurgedCalls | undefined,
	scope: CaptureFilesScope,
	isGone: (pid: number) => boolean,
	storeScope?: StorePurgeScope,
): CapturedPurge {
	const purgedCalls = records.captured.identifiersOf(of);
	const calls =
		of === undefined
			? records.captured.removeAll()
			: records.captured.removeOf(of);
	const folder = records.project.captureFolder;
	const files = removeCaptureFiles(folder, scope, isGone);
	for (const name of files.removed) records.captured.forgetFile(name);
	const filesOfPid = captureFileNamesByPid(folder);
	const leftLive = keepOutOfLiveFiles(records, purgedCalls, filesOfPid, isGone);
	const rewritten = rewriteEndedFiles(records, purgedCalls, filesOfPid, isGone);
	const saidApart = new Set([
		...leftLive.map(({ path }) => relative(folder, path).split(sep).join("/")),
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
		store: purgeStoreOf(records, storeScope ?? { every: true }, isGone),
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
	return purged(records, of, { kind: "graph", ...of }, isGone, {
		runIds,
		graphId: graph.graphId,
	});
}

type CapturedRunsPurge = Omit<CapturedPurge, "files">;

/** A purged store (T95): its rows, and its lines in the capture files: rewritten out of an ended process's files, kept
 * out of the intake for a running process's file of today (T60), `calls` there counting entries. */
export type StoreFilesPurge = StorePurge & {
	rewritten: string[];
	leftLive: LeftLiveFile[];
};

/** A purged entry's mark among the file's purged ids, beside the calls' record ids (the intake skips its lines). */
export const purgedEntryMark = (entry: string) => `entry:${entry}`;

/**
 * The store rows of a scope (T95, records/store-purge.ts), then their lines in every capture file, the version servers'
 * too. An item a running process's file holds stays: the hook writes an item line once per process, and a later
 * snapshot of it would name a hash the records no longer hold.
 */
export function purgeStoreOf(
	records: Records,
	scope: StorePurgeScope,
	isGone: (pid: number, file: string) => boolean = pidIsGone,
): StoreFilesPurge {
	const folder = records.project.captureFolder;
	const files = captureFilesIn(folder).map((name) => ({
		name,
		path: join(folder, name),
		pid: pidOfCaptureFile(name),
	}));
	const running = files.filter(({ pid, path }) => !isGone(pid, path));
	const itemsInUse = new Set<string>();
	for (const { path } of running)
		for (const hash of itemHashesInCaptureFile(path)) itemsInUse.add(hash);
	const store = records.purgeStore(scope, itemsInUse);
	const rewritten: string[] = [];
	const leftLive: LeftLiveFile[] = [];
	if (store.entries.length === 0 && store.items.length === 0)
		return { ...store, rewritten, leftLive };
	// a running process's last file, per folder: the one it still writes (T60)
	const lastOfRunning = new Map<string, string>();
	for (const { name, pid } of running)
		lastOfRunning.set(`${dirname(name)}/${pid}`, name);
	const gone = { entries: new Set(store.entries), items: new Set(store.items) };
	for (const { name, path, pid } of files) {
		if (!existsSync(path)) continue;
		if (lastOfRunning.get(`${dirname(name)}/${pid}`) === name) {
			const held = storeEntriesHeldInCaptureFile(path, gone.entries);
			if (held.size === 0) continue;
			records.captured.keepOutOfFile(name, [...held].map(purgedEntryMark));
			leftLive.push({ path, calls: held.size });
			continue;
		}
		const settled = dropStoreLinesFromCaptureFile(
			path,
			gone,
			records.captured.fileOffset(name),
		);
		if (settled === undefined) continue;
		records.captured.setFileOffset(name, settled);
		rewritten.push(name);
	}
	return { ...store, rewritten, leftLive };
}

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
	return {
		calls,
		...linesDropped(records, held, isGone),
		store: purgeStoreOf(records, { runIds }, isGone),
	};
}

/** The lines of calls gone from the records, out of the raw capture files. */
function linesDropped(
	records: Records,
	gone: Array<{ id: string; pid: number }>,
	isGone: (pid: number) => boolean,
): Pick<CapturedPurge, "rewritten" | "leftLive"> {
	const filesOfPid = captureFileNamesByPid(records.project.captureFolder);
	return {
		leftLive: keepOutOfLiveFiles(records, gone, filesOfPid, isGone),
		rewritten: rewriteEndedFiles(records, gone, filesOfPid, isGone),
	};
}

/**
 * By age: the captured calls of the runs that go, and those as old that are of no run kept, as a graph that isn't in
 * langgraph.json leaves them (`ofNoRun`, how many); their store with them.
 */
export function purgeCapturedOlder(
	records: Records,
	{ runIds, startedBefore }: { runIds: string[]; startedBefore: string },
	isGone: (pid: number) => boolean = pidIsGone,
): CapturedRunsPurge & { ofNoRun: number } {
	const of = { assistantIds: [], runIds };
	const ofRuns = records.captured.identifiersOf(of);
	const calls = records.captured.removeOf(of);
	const ofNoRun = records.captured.identifiersOfNoRunBefore(startedBefore);
	records.captured.removeStartedBefore(startedBefore);
	return {
		calls,
		ofNoRun: ofNoRun.length,
		...linesDropped(records, [...ofRuns, ...ofNoRun], isGone),
		store: purgeStoreOf(records, { runIds, startedBefore }, isGone),
	};
}

/** Every graph's captured calls, but those of a run that fills a case and of the runs it ran with. */
export function purgeCapturedOfEveryGraph(
	records: Records,
	isGone: (pid: number) => boolean = pidIsGone,
): CapturedPurge {
	return purged(records, "every-graph", { kind: "every-file" }, isGone);
}

/** Every captured call of the folder, a case's too. */
export function purgeCapturedAll(
	records: Records,
	isGone: (pid: number) => boolean = pidIsGone,
): CapturedPurge {
	return purged(records, undefined, { kind: "every-file" }, isGone);
}
