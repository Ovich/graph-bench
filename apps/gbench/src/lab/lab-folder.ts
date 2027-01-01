// A lab's folder on disk (call-labs#D12, §5): its files, written as raw bytes, and `.lab/`: the recorded body, the
// index (the base the files started from) and each variant's body, spans and files. The instance alone writes `.lab/`.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LAB_DIR } from "./reading/consts";
import type { LabFiles, WrittenBody } from "./reading/lab-files";
import {
	bodyFile,
	type LabIndex,
	pathInLab,
	type StoredBody,
} from "./reading/lab-folder";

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

export function storeVariant(
	folder: string,
	variant: string,
	written: WrittenBody,
): void {
	writeBody(folder, variant, written);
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

/** Files written as raw bytes, no newline translation (#1114). */
export function writeFiles(folder: string, files: LabFiles): void {
	for (const [file, text] of Object.entries(files))
		writeFileSync(pathInLab(folder, file), Buffer.from(text, "utf8"));
}
