// runs (plan §3): the bench's runs and the others', followed into the records; the run, wait, resume and show verbs.
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";

type InstanceContext = VerbContext<Records>;

import { addressedRunsOf } from "./addressed-runs";
import { keepAppRun, keepEntry, keepEntryOutput } from "./app-runs";
import { folderRunsOf } from "./folder-runs";
import { BLANK_THREAD_WHY, isBlankThread } from "./run-names";
import { runStoreOf, storeGapOf } from "./run-store";

export { findVerb } from "./find-verb";
export { nestedInOf } from "./run-nesting";
export { showVerb } from "./run-show";
export { resumeVerb, runVerb, waitVerb } from "./run-verbs";

/** One watch tick for a server that is up: outside runs (D19). */
function observe(context: InstanceContext, url: string): Promise<void> {
	return folderRunsOf(context).observe(url);
}

/** At the instance's start: rejoin every run recorded running (D17). */
function rejoinRunning(context: InstanceContext): void {
	folderRunsOf(context).rejoinRunning();
}

export const Runs = {
	/** A run's store as the hook kept it: its entry and StoreView; none recorded without the hook. */
	storeOf: runStoreOf,
	/** V4-1: why a Python graph's runs keep no store calls; undefined for a Node graph. */
	storeGapOf,
	/** A recording's stop (recording#D4): its runs still running cut; how many. */
	cutRecording: (context: InstanceContext, recording: number): number =>
		folderRunsOf(context).followed.cutRecording(recording),
	/** app-project#1261: an app project's run, made from its captured calls. */
	keepAppRun,
	/** store-capture §3: a served-graph invocation's run. */
	keepEntry,
	/** T134: an app entry's output, its run's values. */
	keepEntryOutput,
	observe,
	rejoinRunning,
	/** The runs an address names, for a verb acting on their records: a run, or every run of a thread. */
	addressed: addressedRunsOf,
	/** T106b: `thread:` or `<graph_id>/thread:` with no id, refused by every verb with BLANK_THREAD_WHY. */
	isBlankThread,
	BLANK_THREAD_WHY,
};
