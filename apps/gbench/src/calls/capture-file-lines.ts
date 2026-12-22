// A capture file rewritten without some calls' lines (field-017#D10), or read for which calls it holds (T60): the hook's
// lines carry the call's id; a line with none (a status line) stays.
import { readFileSync, renameSync, writeFileSync } from "node:fs";

const NEWLINE = 0x0a;

function lineIdOf(line: Buffer): string | undefined {
	try {
		const parsed = JSON.parse(line.toString("utf8")) as { id?: unknown };
		return typeof parsed.id === "string" ? parsed.id : undefined;
	} catch {
		// a line cut short by a process that died carries no call
		return undefined;
	}
}

/** Each complete line of the file with its byte offset and its call's id (none for a status line or a last line cut short). */
function* callLinesOf(bytes: Buffer) {
	let start = 0;
	while (start < bytes.length) {
		const found = bytes.indexOf(NEWLINE, start);
		const end = found === -1 ? bytes.length : found + 1;
		const line = bytes.subarray(start, end);
		yield { line, start, id: found === -1 ? undefined : lineIdOf(line) };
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
	const kept: Buffer[] = [];
	let removedAny = false;
	let removedBeforeSettled = 0;
	for (const { line, start, id } of callLinesOf(readFileSync(path))) {
		if (id !== undefined && lineIds.has(id)) {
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
