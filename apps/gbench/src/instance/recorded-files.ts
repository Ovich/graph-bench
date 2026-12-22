// The files that follow the records (recording-storage#1241): the capture files, the lab folders and the judges' files,
// removed with the rows they belong to, by `purge --all`; moved aside by the blocks upgrade, whose rows are in its copy of the records.
import { existsSync, readdirSync, renameSync, rmSync } from "node:fs";
import { Calls, type CapturedPurge } from "../calls";
import { Compare } from "../compare";
import { Lab } from "../lab";
import { type Records, Records as RecordsOf } from "../records";
import { Versions } from "../versions";

interface RecordedFilesRemoval {
	/** The captured calls' rows and raw capture files; a file a live hook still writes is left, with why. */
	captured: CapturedPurge;
	/** How many lab folders went, and where they were. */
	labs: number;
	labsFolder: string;
	/** The copies an upgrade made of older records, the lab folders it moved aside, and the copies a gather made. */
	upgradeCopies: string[];
	/** What else the experiments left on the disk, and what it was. */
	ofExperiments: { path: string; what: string }[];
	/** The worktrees of the person's repository the versions ran in: left to them. */
	worktrees: string[];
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
		RecordsOf.checkoutCopiesOf(records.project.recordsFolder),
	].filter(existsSync);
	const ofExperiments = [
		{
			path: Compare.judgesFolder(records.project),
			what: "what the judges read and wrote",
		},
		{ path: Versions.logsOf(records), what: "the versions' logs" },
	].filter(({ path }) => existsSync(path));
	for (const path of [
		labsFolder,
		...ofExperiments.map(({ path }) => path),
		...upgradeCopies,
	])
		rmSync(path, { recursive: true, force: true });
	return {
		captured,
		labs,
		labsFolder,
		upgradeCopies,
		ofExperiments,
		worktrees: Versions.foldersOf(records),
	};
}
