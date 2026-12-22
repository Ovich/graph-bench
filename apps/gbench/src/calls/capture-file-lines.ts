// A capture file rewritten without some calls' lines (field-017#D10): the hook's lines carry the call's id; a line with
// none (a status line) stays.
import { readFileSync, writeFileSync } from "node:fs";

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

/**
 * Rewrites the file without the lines of the calls `lineIds` names. The intake's settled byte moves back by the bytes
 * removed before it; the new one is returned. Nothing is written, and none returned, when no line goes.
 */
export function dropCallsFromCaptureFile(
	path: string,
	lineIds: Set<string>,
	settledOffset: number,
): number | undefined {
	const bytes = readFileSync(path);
	const kept: Buffer[] = [];
	let removedAny = false;
	let removedBeforeSettled = 0;
	let lineStart = 0;
	while (lineStart < bytes.length) {
		const found = bytes.indexOf(NEWLINE, lineStart);
		const end = found === -1 ? bytes.length : found + 1;
		const line = bytes.subarray(lineStart, end);
		const id = found === -1 ? undefined : lineIdOf(line);
		if (id !== undefined && lineIds.has(id)) {
			removedAny = true;
			if (lineStart < settledOffset) removedBeforeSettled += line.length;
		} else kept.push(line);
		lineStart = end;
	}
	if (!removedAny) return undefined;
	writeFileSync(path, Buffer.concat(kept));
	return Math.max(0, settledOffset - removedBeforeSettled);
}
