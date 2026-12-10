// A folder's size on disk, its files summed (index slice #1242): one helper for the index's listing and a purge's
// before and after. A missing folder is 0; an entry that cannot be read is skipped.
import { type Dirent, lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";

export function folderSize(dir: string): number {
	let entries: Dirent[];
	try {
		entries = readdirSync(dir, { withFileTypes: true });
	} catch {
		return 0;
	}
	let bytes = 0;
	for (const entry of entries) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) bytes += folderSize(path);
		else if (entry.isFile())
			try {
				bytes += lstatSync(path).size;
			} catch {
				// gone between the listing and the stat
			}
	}
	return bytes;
}
