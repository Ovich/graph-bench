// A lab's folder on disk (call-labs#D12, §5): its files, written as raw bytes, and `.lab/`: the recorded body, the
// index (the base the files started from) and each variant's body, spans and files. The instance alone writes `.lab/`.
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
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

interface StoredBody {
	spans: BlockSpan[];
	files: LabFiles;
}

export function labsFolderOf(recordsFolder: string): string {
	return join(recordsFolder, "labs");
}

export function labFolderOf(recordsFolder: string, name: string): string {
	return join(labsFolderOf(recordsFolder), name);
}

const bodyFile = (folder: string, variant: string | null) =>
	variant === null
		? join(folder, LAB_DIR, "recorded")
		: join(folder, LAB_DIR, "variants", variant);

function writeBody(
	folder: string,
	variant: string | null,
	written: WrittenBody,
): void {
	const base = bodyFile(folder, variant);
	mkdirSync(join(base, ".."), { recursive: true });
	writeFileSync(`${base}.body`, written.body);
	const stored: StoredBody = { spans: written.spans, files: written.files };
	writeFileSync(`${base}.json`, JSON.stringify(stored));
}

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

export function storeVariant(
	folder: string,
	variant: string,
	written: WrittenBody,
): void {
	writeBody(folder, variant, written);
}

export function readIndex(folder: string): LabIndex {
	return JSON.parse(
		readFileSync(join(folder, LAB_DIR, "index.json"), "utf8"),
	) as LabIndex;
}

export function writeIndex(folder: string, index: LabIndex): void {
	writeFileSync(join(folder, LAB_DIR, "index.json"), JSON.stringify(index));
}

/** A new lab's folder: its files, the recorded body and the index. */
export function writeLab(
	folder: string,
	recorded: WrittenBody,
	index: Omit<LabIndex, "files" | "base">,
): void {
	mkdirSync(join(folder, LAB_DIR), { recursive: true });
	writeFiles(folder, recorded.files);
	writeBody(folder, null, recorded);
	writeIndex(folder, {
		...index,
		files: Object.keys(recorded.files),
		base: null,
	});
}

/** A lab file's path, refused when it would leave the lab's folder (SECURITY.md: a name is the server's words). */
function pathInLab(folder: string, file: string): string {
	const path = join(folder, file);
	const inside = relative(folder, path);
	if (inside === "" || inside.startsWith("..") || isAbsolute(inside))
		throw new Error(`${file}: not a file of the lab's folder`);
	return path;
}

/** Files written as raw bytes, no newline translation (#1114). */
export function writeFiles(folder: string, files: LabFiles): void {
	for (const [file, text] of Object.entries(files))
		writeFileSync(pathInLab(folder, file), Buffer.from(text, "utf8"));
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
