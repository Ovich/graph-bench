// The log of the notes agents left about the bench itself: one file a machine, in the bench's home, a line a note or a
// close, only ever added to (`feedback/notes-log.ts`). A note's number is its place among the notes.
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { FeedbackNote } from "@graph-bench/contracts";
import { benchHomeOf } from "../../lib/bench-home";

export type FeedbackLine =
	| ({ id: string } & Omit<FeedbackNote, "n" | "closed">)
	| { closes: number; at: string; why: string };

export const feedbackLog = () => join(benchHomeOf(), "feedback.jsonl");

export function feedbackMark(): string {
	const stat = statSync(feedbackLog(), { throwIfNoEntry: false });
	return stat ? `${stat.size}@${stat.mtimeMs}` : "";
}

type KeptNote = FeedbackNote & { id: string };
let read: { of: string; notes: KeptNote[] } | undefined;

/** As it is answered: the log's own id of it stays in the log. */
export const answeredNote = ({ id: _, ...note }: KeptNote): FeedbackNote =>
	note;

/** Oldest first; read again only once a line was added. */
export function notesKept(): KeptNote[] {
	const mark = feedbackMark();
	const of = `${feedbackLog()} ${mark}`;
	if (read?.of !== of)
		read = {
			of,
			notes: mark ? notesIn(readFileSync(feedbackLog(), "utf8")) : [],
		};
	return read.notes;
}

/** A line that does not read is passed over, and stays so: no note's number moves. */
function notesIn(log: string): KeptNote[] {
	const notes: KeptNote[] = [];
	for (const line of log.split("\n").flatMap(lineOf)) {
		if ("closes" in line) {
			const note = notes[line.closes - 1];
			if (note) note.closed ??= { at: line.at, why: line.why };
		} else notes.push({ ...line, n: notes.length + 1 });
	}
	return notes;
}

function lineOf(text: string): FeedbackLine[] {
	try {
		const line = JSON.parse(text) as FeedbackLine;
		return "closes" in line || typeof line.text === "string" ? [line] : [];
	} catch {
		return [];
	}
}
