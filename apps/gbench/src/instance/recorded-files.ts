// The files that follow the records (recording-storage#1241): the capture files and the lab folders, removed with the
// rows they belong to, by `purge --all`; moved aside by the blocks upgrade, whose rows are in its copy of the records.
import { existsSync, readdirSync, renameSync, rmSync } from "node:fs";
import { Calls, type CapturedPurge } from "../calls";
import { Lab } from "../lab";
import { type Records, Records as RecordsOf } from "../records";

interface RecordedFilesRemoval {
	/** The captured calls' rows and raw capture files; a file a live hook still writes is left, with why. */
	captured: CapturedPurge;
	/** How many lab folders went, and where they were. */
	labs: number;
	labsFolder: string;
	/** The copies an upgrade made of older records, and the lab folders it moved aside. */
	upgradeCopies: string[];
}

/** Where the blocks upgrade moves the lab folders of the rows it clears. */
export const labsBeforeBlocksOf = (recordsFolder: string): string =>
	`${Lab.folderOf(recordsFolder)}-before-schema8`;

/** The lab folders of the rows the upgrade cleared, out of the new records' way; the capture files stay for the retention. */
export function moveLabsAside(records: Records): void {
	const { recordsFolder } = records.project;
	const labs = Lab.folderOf(recordsFolder);
	const aside = labsBeforeBlocksOf(recordsFolder);
	if (existsSync(labs) && !existsSync(aside)) renameSync(labs, aside);
}

/** Every capture file no live process writes, and every lab folder of this project. */
export function removeRecordedFiles(records: Records): RecordedFilesRemoval {
	const captured = Calls.captured.purgeAll(records);
	const labsFolder = Lab.folderOf(records.project.recordsFolder);
	const labs = existsSync(labsFolder) ? readdirSync(labsFolder).length : 0;
	const upgradeCopies = [
		...RecordsOf.upgradeCopiesIn(records.project.recordsFolder),
		labsBeforeBlocksOf(records.project.recordsFolder),
	].filter(existsSync);
	for (const path of [labsFolder, ...upgradeCopies])
		rmSync(path, { recursive: true, force: true });
	return { captured, labs, labsFolder, upgradeCopies };
}
