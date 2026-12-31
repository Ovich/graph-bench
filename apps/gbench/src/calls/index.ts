// calls (calls plan §3), the bench's own side: a run's model calls, tools and custom events, folded from the bench's own
// runs' streams, read from an outside run's state at its end, and taken in from what the capture hook wrote. How they are
// read is `calls/reading/`. Imports neither runs/, discovery/ nor instance/: it is handed what it folds.
import type { ServerConnection } from "@graph-bench/langgraph";
import { CallFold, type CallsContext, type CallsRun } from "./call-fold";
import { checkoutOfCaptureFile, unnamedGraphLines } from "./capture-files";
import { CaptureIntake } from "./capture-intake";
import {
	purgeCapturedAll,
	purgeCapturedOfEveryGraph,
	purgeCapturedOfGraph,
	purgeCapturedOfRuns,
	purgeCapturedOlder,
	purgeStoreOf,
} from "./capture-purge";
import { retentionDaysOf } from "./capture-retention";
import { captureFilesByPid } from "./reading/capture-files-by-pid";
import { callsFromState } from "./state-calls";

export type { CallsPart, RunOutcome } from "./call-fold";
export type { RootClosing, RootEnd, SeededRoot } from "./capture-intake";
export type { CapturedPurge, StoreFilesPurge } from "./capture-purge";

function follow(context: CallsContext, run: CallsRun): CallFold {
	return new CallFold(context, run);
}

export const Calls = {
	/** The model calls the capture hook saw (capture-hook#D6, #D8, #D14); read by `CallReading`. */
	captured: {
		/** Starts reading the folder's capture files (the retention applied once they are read), every second until stopped. */
		startIntake: CaptureIntake.start,
		/** One read of the capture files now. */
		readNow: CaptureIntake.readNow,
		/** The same of the project's own folder: before a command reads a run that may have just ended. */
		takeIn: CaptureIntake.takeIn,
		readProject: CaptureIntake.readProject,
		/** The root entries a version server's hook named seeded runs' (T71). */
		seededEntriesIn: CaptureIntake.seededEntriesIn,
		purgeAll: purgeCapturedAll,
		purgeOfEveryGraph: purgeCapturedOfEveryGraph,
		purgeOfGraph: purgeCapturedOfGraph,
		purgeOfRuns: purgeCapturedOfRuns,
		purgeOlder: purgeCapturedOlder,
		/** T95: a scope's store rows and their lines in the capture files (`purge exp:<n>` its replays'). */
		purgeStoreOf,
		unnamedGraphLines,
		checkoutOf: checkoutOfCaptureFile,
		/** The hook files of a capture folder by pid, each pid's days in order (T59b). */
		filesByPid: captureFilesByPid,
		/** The days a capture folder keeps its calls. */
		retentionDaysOf,
	},
	follow,
	fromState: (context: CallsContext, run: CallsRun, server: ServerConnection) =>
		callsFromState(context, run, server),
};
