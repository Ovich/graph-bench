// A folder's size on disk, its files summed (index slice #1242): one helper for the index's listing and a purge's
// before and after. A missing folder is 0; an entry that cannot be read is skipped.
import { type Dirent, lstatSync, readdirSync } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";

/** The same sum, read without holding the process: a large home takes seconds, and the index answers other requests meanwhile. */
export async function folderSizeOf(dir: string): Promise<number> {
	let entries: Dirent[];
	try {
		entries = await readdir(dir, { withFileTypes: true });
	} catch {
		return 0;
	}
	const sizes = await Promise.all(
		entries.map((entry) => {
			const path = join(dir, entry.name);
			if (entry.isDirectory()) return folderSizeOf(path);
			if (!entry.isFile()) return 0;
			return lstat(path).then(
				({ size }) => size,
				// gone between the listing and the stat
				() => 0,
			);
		}),
	);
	return sizes.reduce((sum, size) => sum + size, 0);
}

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

/** A file's size, or a folder's files summed; 0 for what is not there, or a link (never followed). */
export function sizeOnDisk(path: string): number {
	const stat = lstatSync(path, { throwIfNoEntry: false });
	return stat?.isFile()
		? stat.size
		: stat?.isDirectory()
			? folderSize(path)
			: 0;
}
