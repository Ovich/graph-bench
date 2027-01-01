// The notes agents left about graph-bench itself: this machine's log, whichever project's page asks.
import type { FeedbackNotes } from "@graph-bench/contracts";
import { FeedbackReading } from "../feedback/reading";
import type { PageAnswers } from "./answers";

export const feedbackRoutes = ({ forPage }: PageAnswers) => ({
	"/api/feedback": forPage(() =>
		Response.json({ notes: FeedbackReading.notes() } satisfies FeedbackNotes),
	),
});
