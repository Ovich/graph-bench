// calls (calls plan §3): a run's model calls, tools and custom events, folded from the bench's own runs' streams,
// read from an outside run's state at its end, and read back by show and the read API. Imports neither runs/,
// discovery/ nor instance/: it is handed what it folds.
import type {
	Block,
	CallDetail,
	CallRow,
	VerbAnswer,
} from "@graph-bench/contracts";
import type { ServerConnection } from "@graph-bench/langgraph";
import type { RecordsReader, RunRow } from "../records";
import { CallFold, type CallsContext, type CallsRun } from "./call-fold";
import { toolBlocksOf } from "./call-parts";
import {
	type RunCallsPart,
	readFromStateOf,
	runCallsPart,
	type ShowOptions,
	showCallForm,
} from "./call-show";
import {
	blocksOfBody,
	callCountsOf,
	callsFromOf,
	detailOf,
	type RunFacts,
	requestOf,
	rowsOf,
	withFactsOf,
} from "./call-views";
import {
	captureFilesByPid,
	checkoutOfCaptureFile,
	unnamedGraphLines,
} from "./capture-files";
import { CaptureIntake } from "./capture-intake";

export type { RootClosing, RootEnd, SeededRoot } from "./capture-intake";

import {
	purgeCapturedAll,
	purgeCapturedOfEveryGraph,
	purgeCapturedOfGraph,
	purgeCapturedOfRuns,
	purgeCapturedOlder,
	purgeStoreOf,
} from "./capture-purge";
import { retentionDaysOf, writeRetentionDays } from "./capture-retention";
import { joinedCallsOf } from "./captured-join";
import { capturedReplyOf } from "./captured-reply";
import { apiErrorOf, readCallsOf } from "./read-calls";
import { type RunStats, runStatsOf } from "./run-stats";
import { callsFromState } from "./state-calls";

export type { CallsPart, RunOutcome } from "./call-fold";
export { callMatches, LABELS_HINT, labelsOfCall } from "./call-labels";
export { countsLine, type RunCallsPart } from "./call-show";
export type { CallFacts, RequestMarker, RunFacts } from "./call-views";

function follow(context: CallsContext, run: CallsRun): CallFold {
	return new CallFold(context, run);
}

function rows(
	context: { records: RecordsReader },
	run: CallsRun,
	facts?: RunFacts,
): CallRow[] {
	const held = context.records.runs.factsOf(run);
	if (!held) return [];
	return rowsOf(held, readCallsOf(context.records, run), facts);
}

function detail(
	context: CallsContext,
	run: CallsRun,
	n: number,
	facts?: RunFacts,
): CallDetail | null {
	const held = context.records.runs.get(run);
	const read = readCallsOf(context.records, run).find(
		(each) => each.record.kind === "model" && each.record.n === n,
	);
	return held && read ? detailOf(held, read, facts) : null;
}

/** Every model call of a run, read once, with its request's blocks: tools, system, messages (trace#1264). */
function details(
	context: CallsContext,
	run: CallsRun,
): { detail: CallDetail; request: Block[] }[] {
	const held = context.records.runs.get(run);
	if (!held) return [];
	return readCallsOf(context.records, run)
		.filter((each) => each.record.kind === "model")
		.map((each) => {
			const detail = detailOf(held, each);
			return {
				detail,
				request: [...toolBlocksOf(detail.tools), ...detail.context],
			};
		});
}

function summary(
	context: CallsContext,
	run: CallsRun,
): { calls: number; tools: number } {
	return callCountsOf(context, run);
}

/** A run's calls for its show (calls#D19): the lines after sprint 2's, their `next:`, the rows for its JSON. */
function runPart(
	context: CallsContext,
	run: RunRow,
	facts?: RunFacts,
	captureOffNow?: boolean,
): RunCallsPart {
	return runCallsPart(context, run, facts, captureOffNow);
}

/** A run's stop counts and capture counts, for the runs the read API serves (field-019#D14). */
function stats(context: CallsContext, run: CallsRun): RunStats {
	return runStatsOf(rows(context, run));
}

/** `show <graph>/<run>/<call>[:<block>]` on a run the caller resolved, `part` what follows the run (calls#D19). */
function show(
	context: CallsContext,
	run: RunRow,
	part: string,
	options: ShowOptions = {},
	facts?: RunFacts,
): VerbAnswer {
	return showCallForm(context, run, part, { ...options, facts });
}

export type { CapturedPurge, StoreFilesPurge } from "./capture-purge";
export type { CapturedCall, JoinedCall } from "./captured-join";
export type { ReadCall } from "./read-calls";
export {
	type RequestSent,
	sentBodyOfCaptured,
	sentOfBody,
	sentOfCaptured,
} from "./request-effort";

export const Calls = {
	/** Everything the model reads of a request's body, as blocks. */
	blocksOfBody,
	/** The model calls the capture hook saw (capture-hook#D6, #D8, #D14); the readers of P2 use `of` and `replyOf`. */
	captured: {
		/** Starts reading the folder's capture files (the retention applied once they are read), every second until stopped. */
		startIntake: CaptureIntake.start,
		/** One read of the capture files now. */
		readNow: CaptureIntake.readNow,
		readProject: CaptureIntake.readProject,
		/** The root entries a version server's hook named seeded runs' (T71). */
		seededEntriesIn: CaptureIntake.seededEntriesIn,
		/** A run's model calls: the stream's each with its captured call, then the captured calls no stream call matches (`seen by the hook only`). */
		of: joinedCallsOf,
		/** A captured call's response as the message it carries. */
		replyOf: capturedReplyOf,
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
		/** The days a capture folder keeps its calls, and `gbench capture --retention`'s write of them. */
		retentionDaysOf,
		writeRetentionDays,
	},
	/** The run's records as every reader reads them: each model call overlaid by its capture, then the calls only the hook saw (capture-hook#D8). */
	read: readCallsOf,
	/** The API's error that explains a failed run, from its first failed captured call (`400 type: message`). */
	apiError: apiErrorOf,
	follow,
	fromState: (context: CallsContext, run: CallsRun, server: ServerConnection) =>
		callsFromState(context, run, server),
	runPart,
	from: callsFromOf,
	readFromState: readFromStateOf,
	show,
	summary,
	stats,
	rows,
	/** Rows read without their cache and cost, with them: what they are read against moves apart from them. */
	withFacts: withFactsOf,
	detail,
	details,
	/** A call's request blocks and its `cache_control` markers, in API order (cost-cache#D14). */
	request: requestOf,
};
