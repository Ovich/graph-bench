// The instance's record, `~/.graph-bench/instances/<hash(realpath)>.json`, readable by the user alone (grounding §5, #D19).

import {
	closeSync,
	existsSync,
	mkdirSync,
	openSync,
	readFileSync,
	realpathSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { benchHomeOf } from "../lib/bench-home";
import { folderHash } from "../lib/folder-hash";
import { restrictToOwner } from "../lib/owner-only-access";
import { processIsAlive } from "../lib/process-alive";
import { Records, RecordsNotCopied } from "../records";

export interface InstanceRecord {
	/** The project's folder, its name in the main checkout; it may not be there when only a branch has it. */
	folder: string;
	/** The repository's main checkout; absent outside git. */
	repository?: string;
	/** The checkout's folder the instance was started from. */
	checkout?: string;
	/** The page's address: held as long as the bench is there, so whether it is, is read from it. */
	port: number;
	/** Where a command is answered, the machinery's own port; absent (a bench of a build before it, or one that starts),
	 * a command goes by `port`. */
	commandsPort?: number;
	/** The secret the CLI shows its instance to post a verb or stop it (functional, not a page's guard: rule 0d). */
	secret: string;
	/** Null once stopped: the port stays recorded, so it is the same at the next start. */
	pid: number | null;
	startedAt: string | null;
	/** T108b: it stopped itself, idle (graph-bench-connect#D3); a start writes the record anew, without it. */
	stoppedIdle?: true;
}

export function canonicalFolder(folder: string): string {
	return realpathSync.native(folder);
}

/** The folder naming the project `folder` belongs to: one for every checkout of a repository. */
export const projectFolderOf = (folder: string): string =>
	Records.keyOf(presentFolder(folder));

/** Its real path; a project's folder that is in no checkout on disk is named as recorded. */
function presentFolder(folder: string): string {
	return existsSync(folder) ? canonicalFolder(folder) : folder;
}

/** Where a project is started again from, with no command's folder to say it: the checkout it was last started from. */
export function lastCheckoutOf(projectFolder: string): string {
	const checkout = readInstanceRecord(projectFolder)?.checkout;
	return checkout && existsSync(checkout) ? checkout : projectFolder;
}

/** `~/.graph-bench` (or `GBENCH_HOME`): the bench's own folder, never a project's. */
export function benchHomeFolder(): string {
	return benchHomeOf();
}

function recordPath(canonical: string): string {
	return join(benchHomeFolder(), "instances", `${folderHash(canonical)}.json`);
}

export function readInstanceRecord(canonical: string): InstanceRecord | null {
	try {
		return JSON.parse(
			readFileSync(recordPath(canonical), "utf8"),
		) as InstanceRecord;
	} catch {
		return null;
	}
}

/** What the instance is busy with, beside its record (`<hash>.busy.json`), so a command it cannot answer can say it. */
const busyPath = (canonical: string) =>
	recordPath(canonical).replace(/\.json$/, ".busy.json");

/** Written by the instance itself around work that keeps it from answering (its start, an upgrade); null clears it. */
export function writeBusyWith(
	canonical: string,
	what: string | { schemas: string } | null,
): void {
	if (what === null) rmSync(busyPath(canonical), { force: true });
	else
		writeFileSync(
			busyPath(canonical),
			JSON.stringify({
				pid: process.pid,
				...(typeof what === "string"
					? { what }
					: { upgrade: { ...what, since: Date.now() } }),
			}),
		);
}

/** An upgrade of the records under way (UP-1): the instance making it, `11 → 12`, and since when. */
export interface UpgradeAtWork {
	pid: number;
	schemas: string;
	/** Epoch ms. */
	since: number;
}

export const upgradeWords = ({ pid, schemas, since }: UpgradeAtWork) =>
	`upgrading its records, schema ${schemas} (pid ${pid}): at work for ${Math.max(1, Math.round((Date.now() - since) / 1000))} s so far, nothing is lost`;

/** What the instance said beside its record; one a process that has ended wrote is cleared. */
function busyNoteOf(canonical: string):
	| {
			pid: number;
			what?: string;
			upgrade?: Omit<UpgradeAtWork, "pid">;
	  }
	| undefined {
	try {
		const said = JSON.parse(readFileSync(busyPath(canonical), "utf8"));
		if (processIsAlive(said.pid)) return said;
		rmSync(busyPath(canonical), { force: true });
	} catch {
		// nothing said, or being written
	}
	return undefined;
}

/** What the instance with this pid said it is busy with; undefined when it said nothing, or another process did. */
export function busyWithOf(canonical: string, pid: number): string | undefined {
	const said = busyNoteOf(canonical);
	return said?.pid === pid ? said.what : undefined;
}

/** The upgrade this folder's instance is making, its process alive. */
export function upgradeAtWork(canonical: string): UpgradeAtWork | undefined {
	const said = busyNoteOf(canonical);
	return said?.upgrade && { pid: said.pid, ...said.upgrade };
}

/** Why an instance could not start, written by it as it ends, read once by whoever started it. */
const faultPath = (canonical: string) =>
	recordPath(canonical).replace(/\.json$/, ".fault.json");

export function writeStartFault(canonical: string, error: unknown): void {
	writeFileSync(
		faultPath(canonical),
		JSON.stringify({
			pid: process.pid,
			why: error instanceof Error ? error.message : String(error),
			isNotCopied: error instanceof RecordsNotCopied,
		}),
	);
}

/** Why the instance with this pid ended as it started, what it said read and cleared. */
export function startFaultOf(canonical: string, pid: number): Error {
	const ended = "the instance ended as it started";
	try {
		const said = JSON.parse(readFileSync(faultPath(canonical), "utf8")) as {
			pid: number;
			why: string;
			isNotCopied: boolean;
		};
		rmSync(faultPath(canonical), { force: true });
		if (said.pid !== pid) return new Error(ended);
		return said.isNotCopied
			? new RecordsNotCopied(said.why)
			: new Error(`${ended}: ${said.why}`);
	} catch {
		return new Error(ended);
	}
}

/** The record of an instance that has stopped: its page's port kept for the next start, its own gone with it. */
export function stoppedRecordOf({
	commandsPort: _,
	...record
}: InstanceRecord): InstanceRecord {
	return { ...record, pid: null, startedAt: null };
}

export function writeInstanceRecord(record: InstanceRecord): void {
	const path = recordPath(record.folder);
	mkdirSync(join(path, ".."), { recursive: true });
	writeFileSync(path, JSON.stringify(record, null, 2), { mode: 0o600 });
	restrictToOwner(path, 0o600);
}

/** Takes the folder's start lock (an exclusive file beside the record), or false when another start holds it. */
export function takeStartLock(
	canonical: string,
	staleAfterMs: number,
): boolean {
	const path = recordPath(canonical).replace(/\.json$/, ".lock");
	mkdirSync(join(path, ".."), { recursive: true });
	try {
		if (Date.now() - statSync(path).mtimeMs > staleAfterMs)
			rmSync(path, { force: true });
	} catch {
		// no lock yet
	}
	try {
		closeSync(openSync(path, "wx"));
		return true;
	} catch {
		return false;
	}
}

/** Never throws: a lock another process removed, or holds for a moment, is gone or goes by its age. */
export function releaseStartLock(canonical: string): void {
	try {
		rmSync(recordPath(canonical).replace(/\.json$/, ".lock"), { force: true });
	} catch {
		// takeStartLock removes it once stale
	}
}
