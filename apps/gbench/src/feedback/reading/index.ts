// The notes agents left about the bench itself, as the page and `gbench feedback list` show them.
import { feedbackMark, notesKept } from "./notes";

export type { FeedbackLine } from "./notes";

export const FeedbackReading = {
	/** Every note of this machine, the newest first. */
	notes: () => notesKept().toReversed(),
	openCount: () => notesKept().filter((note) => !note.closed).length,
	/** Moves with each note left or closed. */
	mark: feedbackMark,
};
