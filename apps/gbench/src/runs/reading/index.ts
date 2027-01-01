// What is shown of a run and of a range of them, worked out from the records: for the page's thread and for the commands
// alike. Nothing here writes.
import { rangeOf, rangeOfOne } from "./range";
import { withReplay } from "./replay-run";
import { runStoreOf } from "./run-store";
import { runDetailOf, runsListed, runsSummed } from "./run-summary";

export { codeOfRun } from "./run-code";
export { outerRunOf, runParentOf } from "./run-nesting";

export const RunReading = {
	/** The records with a replay among their runs, for whoever reads a run by its name. */
	withReplay,
	/** The newest runs as the page's selector lists them. */
	listed: runsListed,
	/** The newest runs, a graph's own when it is named, each with what its calls add up to. */
	summed: runsSummed,
	/** One run whole, but for its calls. */
	detail: runDetailOf,
	/** A run's store as the hook kept it: its entry and StoreView; none recorded without the hook. */
	storeOf: runStoreOf,
	/** A time range's runs, for one view: what the Runs page reads. */
	range: rangeOf,
	/** The same of one run alone. */
	rangeOfOne,
};
