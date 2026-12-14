// The instance's record, `~/.graph-bench/instances/<hash(realpath)>.json`, readable by the user alone (grounding §5, #D19).
import {
	closeSync,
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

export interface InstanceRecord {
	folder: string;
	port: number;
	/** The secret the CLI shows its instance to post a verb or stop it (functional, not a page's guard: rule 0d). */
	secret: string;
	/** Null once stopped: the port stays recorded, so it is the same at the next start. */
	pid: number | null;
	startedAt: string | null;
}

export function canonicalFolder(folder: string): string {
	return realpathSync.native(folder);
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
