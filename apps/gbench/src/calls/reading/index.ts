// A run's model calls, tools and custom events, as they are read: each laid over by what the capture hook saw of it, then
// listed, opened, counted and shown. What the hook wrote and nobody took in yet is not in them: a command that must have it
// takes it in first (`Calls.captured.takeIn`).
import type {
	Block,
	CallDetail,
	CallRow,
	VerbAnswer,
} from "@graph-bench/contracts";
import type { RunRef, RunRow } from "../../records/reader";
import { toolBlocksOf } from "./call-parts";
import {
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
import { captureFilesByPid } from "./capture-files-by-pid";
import { joinedCallsOf } from "./captured-join";
import { capturedReplyOf } from "./captured-reply";
import {
	apiErrorOf,
	type CallsOf,
	callsStampOf,
	readCallsAhead,
	readCallsOf,
} from "./read-calls";
import { type RunStats, runStatsOf } from "./run-stats";

export { callMatches, LABELS_HINT, labelsOfCall } from "./call-labels";
export { countsLine, type RunCallsPart } from "./call-show";
export type { CallFacts, RequestMarker, RunFacts } from "./call-views";
export type { CapturedCall, JoinedCall } from "./captured-join";
export { pathOfNamespace } from "./namespace-path";
export type { ReadCall } from "./read-calls";
export {
	type RequestSent,
	sentBodyOfCaptured,
	sentOfBody,
	sentOfCaptured,
} from "./request-effort";

function rows({ records }: CallsOf, run: RunRef, facts?: RunFacts): CallRow[] {
	const held = records.runs.factsOf(run);
	if (!held) return [];
	return rowsOf(held, readCallsOf(records, run), facts);
}

function detail(
	{ records }: CallsOf,
	run: RunRef,
	n: number,
	facts?: RunFacts,
): CallDetail | null {
	const held = records.runs.get(run);
	const read = readCallsOf(records, run).find(
		(each) => each.record.kind === "model" && each.record.n === n,
	);
	return held && read ? detailOf(held, read, facts) : null;
}

/** Every model call of a run, read once, with its request's blocks: tools, system, messages (trace#1264). */
function details(
	{ records }: CallsOf,
	run: RunRef,
): { detail: CallDetail; request: Block[] }[] {
	const held = records.runs.get(run);
	if (!held) return [];
	return readCallsOf(records, run)
		.filter((each) => each.record.kind === "model")
		.map((each) => {
			const detail = detailOf(held, each);
			return {
				detail,
				request: [...toolBlocksOf(detail.tools), ...detail.context],
			};
		});
}

/** A run's stop counts and capture counts, for the runs the read API serves (field-019#D14). */
const stats = (from: CallsOf, run: RunRef): RunStats =>
	runStatsOf(rows(from, run));

const show = (
	from: CallsOf,
	run: RunRow,
	part: string,
	options: ShowOptions = {},
	facts?: RunFacts,
): VerbAnswer => showCallForm(from, run, part, { ...options, facts });

export const CallReading = {
	/** The run's records as every reader reads them: each model call overlaid by its capture, then the calls only the hook saw (capture-hook#D8). */
	read: readCallsOf,
	/** One ended run's, a call at a time, for the next `read` of it to be at once. */
	readAhead: readCallsAhead,
	/** Moves as a run's calls do: what was read of them stands until then. */
	stampOf: callsStampOf,
	rows,
	/** Rows read without their cache and cost, with them: what they are read against moves apart from them. */
	withFacts: withFactsOf,
	detail,
	details,
	summary: callCountsOf,
	stats,
	from: callsFromOf,
	readFromState: readFromStateOf,
	/** The API's error that explains a failed run, from its first failed captured call (`400 type: message`). */
	apiError: apiErrorOf,
	/** Everything the model reads of a request's body, as blocks. */
	blocksOfBody,
	/** A call's request blocks and its `cache_control` markers, in API order (cost-cache#D14). */
	request: requestOf,
	/** A run's calls for its show (calls#D19): the lines after sprint 2's, their `next:`, the rows for its JSON. */
	runPart: runCallsPart,
	/** `show <graph>/<run>/<call>[:<block>]` on a run the caller resolved, `part` what follows the run (calls#D19). */
	show,
	/** The model calls the capture hook saw (capture-hook#D6, #D8, #D14). */
	captured: {
		/** A run's model calls: the stream's each with its captured call, then the captured calls no stream call matches (`seen by the hook only`). */
		of: joinedCallsOf,
		/** A capture folder's own files by the pid that wrote them, each pid's oldest day first. */
		filesByPid: captureFilesByPid,
		/** A captured call's response as the message it carries. */
		replyOf: capturedReplyOf,
	},
};
