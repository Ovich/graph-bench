// A capture file rewritten without some calls' lines (field-017#D10), or read for which calls it holds (T60): the hook's
// lines carry the call's id; a line with none (a status line) stays. A purged store's lines too, by entry and item hash (T95).
import { readFileSync, renameSync, writeFileSync } from "node:fs";

const NEWLINE = 0x0a;

/** What a purge reads of a line: its call's id, the store entry it belongs to, an item line's hash (T95). */
interface LineMarks {
	id?: string;
	entry?: string;
	itemHash?: string;
}

/** The store lines `entry` names (FORMAT.md, Store capture lines); a call line carries it as a tag only. */
export const STORE_LINE_TYPES = new Set([
	"invoke",
	"store",
	"snapshot",
	"outside_read",
	"not_hermetic",
	"root_ended",
	"invoke_output",
	"step",
]);

function marksOf(line: Buffer): LineMarks {
	try {
		const parsed = JSON.parse(line.toString("utf8")) as {
			id?: unknown;
			type?: unknown;
			entry?: unknown;
			hash?: unknown;
		};
		return {
			...(typeof parsed.id === "string" ? { id: parsed.id } : {}),
			...(STORE_LINE_TYPES.has(parsed.type as string) &&
			typeof parsed.entry === "string"
				? { entry: parsed.entry }
				: {}),
			...(parsed.type === "item" && typeof parsed.hash === "string"
				? { itemHash: parsed.hash }
				: {}),
		};
	} catch {
		// a line cut short by a process that died carries no call
		return {};
	}
}

/** Each complete line of the file with its byte offset and what a purge reads of it (none for a last line cut short). */
function* callLinesOf(bytes: Buffer) {
	let start = 0;
	while (start < bytes.length) {
		const found = bytes.indexOf(NEWLINE, start);
		const end = found === -1 ? bytes.length : found + 1;
		const line = bytes.subarray(start, end);
		const marks = found === -1 ? {} : marksOf(line);
		yield { line, start, id: marks.id, marks };
		start = end;
	}
}

/** Which of the calls `lineIds` names have lines in the file. */
export function callsHeldInCaptureFile(
	path: string,
	lineIds: Set<string>,
): Set<string> {
	const held = new Set<string>();
	for (const { id } of callLinesOf(readFileSync(path)))
		if (id !== undefined && lineIds.has(id)) held.add(id);
	return held;
}

/**
 * Rewrites the file without the lines of the calls `lineIds` names. The intake's settled byte moves back by the bytes
 * removed before it; the new one is returned. Nothing is written, and none returned, when no line goes. Written beside,
 * then renamed over it (field-017#D3): a reader never sees it half written.
 */
export function dropCallsFromCaptureFile(
	path: string,
	lineIds: Set<string>,
	settledOffset: number,
): number | undefined {
	return dropLinesFromCaptureFile(
		path,
		({ id }) => id !== undefined && lineIds.has(id),
		settledOffset,
	);
}

/** The store rows a purge deleted (T95): the entries, and the items no snapshot holds any more. */
interface StoreLinesGone {
	entries: ReadonlySet<string>;
	items: ReadonlySet<string>;
}

const isStoreLineGone = (gone: StoreLinesGone) => (marks: LineMarks) =>
	(marks.entry !== undefined && gone.entries.has(marks.entry)) ||
	(marks.itemHash !== undefined && gone.items.has(marks.itemHash));

/** The file rewritten without the purged store's lines (T95), as `dropCallsFromCaptureFile`. */
export function dropStoreLinesFromCaptureFile(
	path: string,
	gone: StoreLinesGone,
	settledOffset: number,
): number | undefined {
	return dropLinesFromCaptureFile(path, isStoreLineGone(gone), settledOffset);
}

/** Which of the purged entries have store lines in the file (a running process's file of today, kept out, T60). */
export function storeEntriesHeldInCaptureFile(
	path: string,
	entries: ReadonlySet<string>,
): Set<string> {
	const held = new Set<string>();
	for (const { marks } of callLinesOf(readFileSync(path)))
		if (marks.entry !== undefined && entries.has(marks.entry))
			held.add(marks.entry);
	return held;
}

/** The item hashes the file's item lines carry: a running process writes each once, and may name it again (T95). */
export function itemHashesInCaptureFile(path: string): Set<string> {
	const hashes = new Set<string>();
	for (const { marks } of callLinesOf(readFileSync(path)))
		if (marks.itemHash !== undefined) hashes.add(marks.itemHash);
	return hashes;
}

function dropLinesFromCaptureFile(
	path: string,
	isDropped: (marks: LineMarks) => boolean,
	settledOffset: number,
): number | undefined {
	const kept: Buffer[] = [];
	let removedAny = false;
	let removedBeforeSettled = 0;
	for (const { line, start, marks } of callLinesOf(readFileSync(path))) {
		if (isDropped(marks)) {
			removedAny = true;
			if (start < settledOffset) removedBeforeSettled += line.length;
		} else kept.push(line);
	}
	if (!removedAny) return undefined;
	const beside = `${path}.purging`;
	writeFileSync(beside, Buffer.concat(kept));
	renameSync(beside, path);
	return Math.max(0, settledOffset - removedBeforeSettled);
}
