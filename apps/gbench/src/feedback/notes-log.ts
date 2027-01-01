// What is added to the log of notes (`reading/notes.ts` reads it): by the CLI alone, one append a line.
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { FeedbackNote } from "@graph-bench/contracts";
import type { FeedbackLine } from "./reading";
import { answeredNote, feedbackLog, notesKept } from "./reading/notes";

/** Each line begins with its own newline, so one cut short by a crash takes none after it along. */
function add(line: FeedbackLine): void {
	mkdirSync(dirname(feedbackLog()), { recursive: true });
	appendFileSync(feedbackLog(), `\n${JSON.stringify(line)}`);
}

/** The note as kept: its number read back, another agent's being perhaps written at the same moment. */
export function addNote(
	note: Omit<FeedbackNote, "n" | "closed">,
): FeedbackNote {
	const id = crypto.randomUUID();
	add({ id, ...note });
	const kept = notesKept().find((each) => each.id === id);
	if (!kept) throw new Error(`the note can't be read back in ${feedbackLog()}`);
	return answeredNote(kept);
}

export const closeNote = (n: number, why: string): void =>
	add({ closes: n, at: new Date().toISOString(), why });
