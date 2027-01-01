// A lab's folder on disk, read (call-labs#D12, §5): its files, and `.lab/`: the recorded body, the index (the base the
// files started from) and each variant's body, spans and files. `lab/lab-folder.ts` writes them, the instance alone.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import type { CallCapture } from "@graph-bench/contracts";
import { LAB_DIR } from "./consts";
import type { LabFiles, WrittenBody } from "./lab-files";
import type { BlockSpan } from "./request-body";

/** What `.lab/index.json` holds. */
export interface LabIndex {
	/** The files the bench wrote: the only ones it reads back. */
	files: string[];
	/** The variant the files started from; null until the first send (the recorded body). */
	base: string | null;
	/** The call's graph language, for `anthropic-version` (call-labs#D10). */
	language: "js" | "python";
	/** What the rebuild could not keep (call-labs#D34), said by `lab` and `show`. */
	note?: string;
	/** The source call's capture kind (field-019#D4); absent for a lab opened before 0.1.9 or from a variant. */
	capture?: CallCapture;
}

export interface StoredBody {
	spans: BlockSpan[];
	files: LabFiles;
}

export function labsFolderOf(recordsFolder: string): string {
	return join(recordsFolder, "labs");
}

export function labFolderOf(recordsFolder: string, name: string): string {
	return join(labsFolderOf(recordsFolder), name);
}

export const bodyFile = (folder: string, variant: string | null) =>
	variant === null
		? join(folder, LAB_DIR, "recorded")
		: join(folder, LAB_DIR, "variants", variant);

/** The recorded body (variant null) or a variant's, as it was sent. */
export function readBody(
	folder: string,
	variant: string | null,
): WrittenBody | undefined {
	const base = bodyFile(folder, variant);
	if (!existsSync(`${base}.body`)) return undefined;
	const stored = JSON.parse(readFileSync(`${base}.json`, "utf8")) as StoredBody;
	return { body: readFileSync(`${base}.body`), ...stored };
}

export function readIndex(folder: string): LabIndex {
	return JSON.parse(
		readFileSync(join(folder, LAB_DIR, "index.json"), "utf8"),
	) as LabIndex;
}

/** A lab file's path, refused when it would leave the lab's folder (SECURITY.md: a name is the server's words). */
export function pathInLab(folder: string, file: string): string {
	const path = join(folder, file);
	const inside = relative(folder, path);
	if (inside === "" || inside.startsWith("..") || isAbsolute(inside))
		throw new Error(`${file}: not a file of the lab's folder`);
	return path;
}

/** The bench's files as they are now, and the others in the folder, named once ("ignored: notes.txt"). */
export function readFiles(
	folder: string,
	index: LabIndex,
): { files: LabFiles; ignored: string[] } {
	const files: LabFiles = {};
	for (const file of index.files) {
		const path = pathInLab(folder, file);
		if (existsSync(path)) files[file] = readFileSync(path, "utf8");
	}
	const ignored = readdirSync(folder).filter(
		(file) => file !== LAB_DIR && !index.files.includes(file),
	);
	return { files, ignored };
}
