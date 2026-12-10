// The files that follow the records (recording-storage#1241): the capture files and the lab folders, removed with the
// rows they belong to, by `purge --all` and by the blocks upgrade's clear at the instance's start.
import { existsSync, readdirSync, rmSync } from "node:fs";
import { Calls, type CapturedPurge } from "../calls";
import { Lab } from "../lab";
import type { Records } from "../records";

export interface RecordedFilesRemoval {
	/** The captured calls' rows and raw capture files; a file a live hook still writes is left, with why. */
	captured: CapturedPurge;
	/** How many lab folders went, and where they were. */
	labs: number;
	labsFolder: string;
}

/** Every capture file no live process writes, and every lab folder of this project. */
export function removeRecordedFiles(records: Records): RecordedFilesRemoval {
	const captured = Calls.captured.purgeAll(records);
	const labsFolder = Lab.folderOf(records.project.recordsFolder);
	const labs = existsSync(labsFolder) ? readdirSync(labsFolder).length : 0;
	rmSync(labsFolder, { recursive: true, force: true });
	return { captured, labs, labsFolder };
}
