// The capture folder's own files, by the process whose hook wrote them.
import { readdirSync } from "node:fs";
import { join } from "node:path";

/** A hook's file name: its pid, then its UTC day (none from a hook before T59b). */
const CAPTURE_FILE_NAME = /^(\d+)(?:\.\d{4}-\d{2}-\d{2})?\.jsonl$/;

/** The folder's own hook files (the versions' aside) by pid, each pid's paths oldest day first. */
export function captureFilesByPid(folder: string): Map<number, string[]> {
	const byPid = new Map<number, string[]>();
	let names: string[] = [];
	try {
		names = readdirSync(folder).sort();
	} catch {
		// no hook wrote here yet
	}
	for (const name of names) {
		const pid = Number(CAPTURE_FILE_NAME.exec(name)?.[1]);
		if (Number.isInteger(pid))
			byPid.set(pid, [...(byPid.get(pid) ?? []), join(folder, name)]);
	}
	return byPid;
}
