// T151: an intake before V3-17 could close a call `incomplete` whose response and done its process wrote right after the
// read. The first intake after the upgrade completes each such call from its kept capture file, once (a mark in the
// records), and says how many; a call whose file is gone, or whose file holds no done, stays as it is.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type CapturedCallCreation, Records } from "../records";
import { CaptureCallsFold } from "./capture-calls-fold";
import { captureFilesIn, pidOfCaptureFile } from "./capture-files";
import { CAPTURE_INCOMPLETE } from "./consts";

/** The records' mark that the repair ran: a second intake never reads the files for it again. */
const CUT_CALLS_REPAIRED_KEY = "repaired:v3-17-cut-calls";

interface CutCallsRepair {
	/** The capture folder the intake reads. */
	folder: string;
	/** Whether a capture file's process is gone: only a gone process's file holds all it will. */
	isGone: (pid: number, file: string) => boolean;
	/** The folder is an app project's: its calls keyed as the intake keys them. */
	app: boolean;
	/** Each call completed, with its file: its run's end moves as a kept call's does. */
	completed?(call: CapturedCallCreation, file: string): void;
}

/** The calls of one file a fold of all its lines completes. */
function completedCallsIn(path: string, app: boolean): CapturedCallCreation[] {
	let text: string;
	try {
		text = readFileSync(path, "utf8");
	} catch {
		return [];
	}
	const fold = new CaptureCallsFold(app);
	const completed: CapturedCallCreation[] = [];
	for (const line of text.split("\n")) {
		let parsed: unknown;
		try {
			parsed = JSON.parse(line);
		} catch {
			continue;
		}
		const call = fold.take(parsed, 0);
		if (call) completed.push(call);
	}
	return completed;
}

/** Completes the calls an earlier intake cut, once per records; returns how many. */
export function completeCutCalls(
	records: Records,
	repair: CutCallsRepair,
): number {
	if (records.meta.get(CUT_CALLS_REPAIRED_KEY) !== undefined) return 0;
	const cut = records.captured.identifiersWithError(CAPTURE_INCOMPLETE);
	const cutPids = new Set(cut.map((call) => call.pid));
	const cutIds = new Set(cut.map((call) => call.id));
	let completedCount = 0;
	for (const name of captureFilesIn(repair.folder)) {
		const pid = pidOfCaptureFile(name);
		const path = join(repair.folder, name);
		if (!cutPids.has(pid) || !repair.isGone(pid, path)) continue;
		for (const call of completedCallsIn(path, repair.app)) {
			if (!cutIds.has(call.id)) continue;
			if (!records.captured.completeCut(call, CAPTURE_INCOMPLETE)) continue;
			cutIds.delete(call.id);
			completedCount++;
			repair.completed?.(call, path);
		}
	}
	records.meta.set(CUT_CALLS_REPAIRED_KEY, new Date().toISOString());
	if (completedCount)
		Records.sayOnce(
			records.project.recordsFolder,
			`completed ${completedCount} call${completedCount === 1 ? "" : "s"} an earlier intake had cut (V3-17)`,
		);
	return completedCount;
}
