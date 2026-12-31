// The addresses the page's thread answers itself, from the records: one line for each routes file of this folder, whose
// addresses leave `STILL_HANDED_ON` in the same change.
import type { PageAnswers } from "./answers";
import type { PageThreadStart } from "./thread-messages";

/** What the bench is, for an answer that says it, and the way to the machinery for one it alone can give. */
export interface AskedOf {
	bench: PageThreadStart;
	handOn: (
		request: Request,
		server: Bun.Server<undefined>,
	) => Promise<Response>;
}

export const answeredHere = (_answers: PageAnswers, _asked: AskedOf) => ({});
