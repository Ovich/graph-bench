// The instance's record, `~/.graph-bench/instances/<hash(realpath)>.json`, readable by the user alone (grounding §5, #D19).
import { createHash } from "node:crypto";
import {
	chmodSync,
	closeSync,
	mkdirSync,
	openSync,
	readFileSync,
	realpathSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";

export interface InstanceRecord {
	folder: string;
	port: number;
	/** The secret the CLI shows its instance to mint a link or stop it; never a page's token. */
	secret: string;
	/** Null once stopped: the port stays recorded, so it is the same at the next start. */
	pid: number | null;
	startedAt: string | null;
}

export function canonicalFolder(folder: string): string {
	return realpathSync.native(folder);
}

export function folderHash(canonical: string): string {
	return createHash("sha256").update(canonical).digest("hex").slice(0, 16);
}

function recordPath(canonical: string): string {
	return join(
		homedir(),
		".graph-bench",
		"instances",
		`${folderHash(canonical)}.json`,
	);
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
	chmodSync(path, 0o600);
	if (process.platform === "win32") restrictToUserOnWindows(path);
}

/** Windows ignores the mode: the file's ACL is cut to its user alone. */
function restrictToUserOnWindows(path: string): void {
	Bun.spawnSync(
		["icacls", path, "/inheritance:r", "/grant:r", `${userInfo().username}:F`],
		{ stdout: "ignore", stderr: "ignore" },
	);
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

export function releaseStartLock(canonical: string): void {
	rmSync(recordPath(canonical).replace(/\.json$/, ".lock"), { force: true });
}
