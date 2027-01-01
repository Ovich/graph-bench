// The addresses the page's thread answers itself, from the records: one line for each routes file of this folder, whose
// addresses leave `STILL_HANDED_ON` in the same change.
import type { PageAnswers } from "./answers";
import { benchRoutes } from "./bench-routes";
import { experimentDetailRoutes } from "./experiment-detail-routes";
import { experimentsRoutes } from "./experiments-routes";
import { feedbackRoutes } from "./feedback-routes";
import { graphRoutes } from "./graph-routes";
import { labRoutes } from "./lab-routes";
import { liveRoutes } from "./live-routes";
import { runRoutes } from "./run-routes";
import { spendRoutes } from "./spend-routes";
import { stateRoutes } from "./state-routes";
import type { PageThreadStart } from "./thread-messages";

/** What the bench is, for an answer that says it, and the way to the machinery for one it alone can give. */
export interface AskedOf {
	bench: PageThreadStart;
	handOn: (
		request: Request,
		server: Bun.Server<undefined>,
	) => Promise<Response>;
	/** Told how many pages are open, each time one opens or closes. */
	onPagesOpen: (open: number) => void;
}

export const answeredHere = (answers: PageAnswers, asked: AskedOf) => ({
	...benchRoutes(answers),
	...experimentsRoutes(answers),
	...graphRoutes(answers, asked),
	...feedbackRoutes(answers),
	...experimentDetailRoutes(answers, asked),
	...labRoutes(answers),
	...runRoutes(answers),
	...spendRoutes(answers),
	...liveRoutes(answers, asked),
	...stateRoutes(answers, asked),
});
