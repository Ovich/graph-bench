import { chmodSync } from "node:fs";
import { userInfo } from "node:os";

/** Cuts a file or folder to its owner alone: the mode on POSIX; on Windows, which ignores it, the ACL. */
export function restrictToOwner(path: string, mode: number): void {
	chmodSync(path, mode);
	if (process.platform !== "win32") return;
	Bun.spawnSync(
		["icacls", path, "/inheritance:r", "/grant:r", `${userInfo().username}:F`],
		{ stdout: "ignore", stderr: "ignore", windowsHide: true },
	);
}
