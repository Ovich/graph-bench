// Why a view of a range has nothing of a run: it did nothing of the kind, or the bench could not see it. The two are never
// told alike: what was not seen is no 0.
import { type CallsFrom, noCallWordsOf, type RunStatus } from "./index";
import type { RangeView } from "./range";
import { pythonStoreGapOf } from "./store";

export type RangeNothing =
	/** Watched, and it did none: the only one that is a 0. */
	| "none"
	/** Calls, Cost and Cache: no call was kept, whatever it made. */
	| "calls-not-kept"
	/** Cost and Cache: its calls say no usage. */
	| "no-usage"
	| "no-store-hook"
	| "python-store"
	/** Client: what it streamed was not heard; what it was given and gave back may be there. */
	| "not-listened"
	| "state-not-kept"
	/** Graph: no task and no call. */
	| "steps-not-kept";

/** The code in a few words, the same on the page and in `show`. */
export function nothingWordsOf(
	view: RangeView,
	run: { graphId: string; callsFrom: CallsFrom; status: RunStatus },
	code: RangeNothing,
): string {
	switch (code) {
		case "none":
			return NONE_WORDS[view] ?? noCallWordsOf(run);
		case "calls-not-kept":
			return noCallWordsOf(run);
		case "no-usage":
			return "its calls say no usage";
		case "no-store-hook":
			return "no store calls kept: recorded without the store hook";
		case "python-store":
			return `no store calls kept: ${pythonStoreGapOf([run.graphId])}`;
		case "not-listened":
			return "its events were not listened to";
		case "state-not-kept":
			return "nothing of its state kept";
		case "steps-not-kept":
			return "neither its steps nor its calls kept";
	}
}

/** Of the views whose rows are no calls. */
const NONE_WORDS: Partial<Record<RangeView, string>> = {
	client: "no custom event",
	state: "no state written",
	store: "no store operation",
	graph: "no step",
};
