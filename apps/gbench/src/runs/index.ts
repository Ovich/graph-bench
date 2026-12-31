// runs (plan §3): the bench's runs and the others', followed into the records; the run, wait, resume and show verbs.
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";

type InstanceContext = VerbContext<Records>;

import { addressedRunsOf } from "./addressed-runs";
import {
	closeEntryRuns,
	keepAppRun,
	keepEntry,
	keepEntryOutput,
	PROCESS_ENDED_WORDS,
	runsInProgress,
} from "./app-runs";
import { keepEntryStep } from "./entry-steps";
import { folderRunsOf } from "./folder-runs";
import { rangeOf, rangeOfOne } from "./range";
import { RunReading } from "./reading";
import { BLANK_THREAD_WHY, isBlankThread } from "./run-names";
import { parentCallOf } from "./run-nesting";
import { runStoreOf } from "./run-store";

export { findVerb } from "./find-verb";
export { codeOfRun } from "./run-code";
export { nestedInOf } from "./run-nesting";
export { showVerb } from "./run-show";
export { resumeVerb, runVerb, waitVerb } from "./run-verbs";
export { isServedByApp } from "./served-by-app";

/** One watch tick for a server that is up: outside runs (D19). */
function observe(context: InstanceContext, url: string): Promise<void> {
	return folderRunsOf(context).observe(url);
}

/** At the instance's start: rejoin every run recorded running (D17). */
function rejoinRunning(context: InstanceContext): void {
	folderRunsOf(context).rejoinRunning();
}

export const Runs = {
	/** The servers attached to the folder, as its runs follow them. */
	discoveryOf: (context: InstanceContext) => folderRunsOf(context).discovery,
	/** L-6: the outer run's first call made in a nested run, its address; none for a run nested in none. */
	parentCallOf,
	/** A run's store as the hook kept it: its entry and StoreView; none recorded without the hook. */
	storeOf: runStoreOf,
	/** A time range's runs, for one view: what the Runs page reads. */
	range: rangeOf,
	/** The same of one run alone. */
	rangeOfOne,
	/** The records with a replay among their runs, for whoever reads a run by its name. */
	withReplay: RunReading.withReplay,
	/** app-project#1261: an app project's run, made from its captured calls. */
	keepAppRun,
	/** store-capture §3: a served-graph invocation's run. */
	keepEntry,
	/** T134: an app entry's output, its run's values. */
	keepEntryOutput,
	/** An app entry's steps, its run's as a server run's stream gives them. */
	keepEntryStep,
	/** L-1: the runs of the roots whose end the intake read, closed. */
	closeEntryRuns,
	/** L-1: what a run says when the app's process ended before it. */
	PROCESS_ENDED_WORDS,
	/** L-1: the runs going on now, of any origin. */
	inProgress: runsInProgress,
	observe,
	rejoinRunning,
	/** The runs an address names, for a verb acting on their records: a run, or every run of a thread. */
	addressed: addressedRunsOf,
	/** T106b: `thread:` or `<graph_id>/thread:` with no id, refused by every verb with BLANK_THREAD_WHY. */
	isBlankThread,
	BLANK_THREAD_WHY,
};
