import { chmodSync, readdirSync, statSync } from "node:fs";
import { userInfo } from "node:os";

/**
 * Cuts a file or folder to its owner alone: the mode on POSIX; on Windows, which ignores it, the ACL. A folder's grant is
 * inherited by what is made in it, now or before: without that, a folder made inside it earlier (the capture folder, by
 * `gbench capture on` before the instance's first start) would lose its inherited access when this ACL drops inheritance,
 * and be left with none.
 */
export function restrictToOwner(path: string, mode: number): void {
	chmodSync(path, mode);
	if (process.platform !== "win32") return;
	const grant = statSync(path).isDirectory() ? "(OI)(CI)F" : "F";
	Bun.spawnSync(
		[
			"icacls",
			path,
			"/inheritance:r",
			"/grant:r",
			`${userInfo().username}:${grant}`,
		],
		{ stdout: "ignore", stderr: "ignore", windowsHide: true },
	);
}

/**
 * A folder the user cannot read (Windows: one an earlier owner-only cut left with no access): inheritance turned on again and
 * the user granted it, once. Returns whether it was repaired; a folder that reads, or any POSIX one, is left alone.
 */
export function repairUnreadableFolder(path: string): boolean {
	if (process.platform !== "win32") return false;
	try {
		readdirSync(path);
		return false;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
	}
	Bun.spawnSync(
		[
			"icacls",
			path,
			"/inheritance:e",
			"/grant",
			`${userInfo().username}:(OI)(CI)F`,
			"/T",
			"/C",
		],
		{ stdout: "ignore", stderr: "ignore", windowsHide: true },
	);
	return true;
}
