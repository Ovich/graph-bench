// A run's calls as the readers read them (capture-hook#D8): the stream's calls, each laid over by what the hook captured of
// it (the request as sent, the response as received, the usage the API reported), then the calls only the hook saw. Every
// reader (show, the read API, cost, cache, labs) reads a call through here, so a captured call is read first and a stream
// call second, and nothing else knows how the two were joined.
import type { CallCapture } from "@graph-bench/contracts";
import type { Part } from "@graph-bench/langgraph";
import { type Fields, isFields, numberOf } from "../../lib/json-fields";
import type { Pause } from "../../lib/work-slices";
import type {
	CallRecord,
	CapturedCallRecord,
	RecordsReader,
	RunFacts,
	RunRef,
} from "../../records/reader";
import { type CapturedCall, joinedCallsOf } from "./captured-join";
import { capturedReplyOf } from "./captured-reply";
import {
	type CapturedRequest,
	capturedRequestOf,
	partOfBlock,
} from "./captured-request";
import { pathOfNamespace } from "./namespace-path";

/** Whose calls are read. */
export interface CallsOf {
	records: RecordsReader;
}

/** Whether the hook saw a model call: the join of the stream's calls to the captured ones. */
type CaptureJoin = "captured" | "not captured" | "seen by the hook only";

/** Where a read call comes from, as every answer says it (field-017#D7): a captured record, the stream, or the state. */
export function captureOf(read: ReadCall): CallCapture {
	if (read.joined !== "not captured") return "exact";
	return read.record.source === "state" ? "state" : "stream";
}

/** Whether a model call was answered as a stream (US5): its answer says so; a call still answering is streamed once a chunk came; unknown otherwise (a state call, a record from before the flag). */
export function streamedOf(call: CallRecord): boolean | undefined {
	const stored = isFields(call.response) ? call.response.streamed : undefined;
	if (typeof stored === "boolean") return stored;
	return call.firstContentMs === undefined ? undefined : true;
}

/** One call of a run as read: the record the readers share, and what the hook added to it. */
export interface ReadCall {
	record: CallRecord;
	/** How a model call joined the hook's records (capture-hook#D8); absent for a tool or a custom row. */
	joined?: CaptureJoin;
	captured?: CapturedCall;
	request?: CapturedRequest;
	/** L-6: `<graph>/<run>` of the nested run the hook saw make the call, when it is not the run read. */
	nestedRun?: string;
}

/** What a captured call's bytes say, read once: its request, and its answer as a stored response and usage. */
interface Derived {
	request?: CapturedRequest;
	response?: {
		role: "assistant";
		parts: Part[];
		stopReason?: string | null;
		/** Whether the API answered as a server-sent event stream: false for a call made without streaming (US5). */
		streamed: boolean;
	};
	/** The API's own usage, as the answer carried it. */
	apiUsage?: Fields;
	error?: string;
	/** The call's own labels the hook saw (run name, tags). */
	labels?: string[];
}

const DERIVED_KEPT_MOST = 500;
const derivedByCall = new Map<string, Derived>();

function derivedOf(call: CapturedCallRecord): Derived {
	const key = `${call.id}|${call.doneAt ?? ""}|${call.responseBody?.length ?? 0}|${call.requestBody?.length ?? 0}`;
	const kept = derivedByCall.get(key);
	if (kept) return kept;
	const reply = capturedReplyOf(call);
	const message = isFields(reply.message) ? reply.message : undefined;
	const derived: Derived = {
		...(call.labels?.length ? { labels: call.labels } : {}),
		request: capturedRequestOf(call),
		...(message
			? {
					response: {
						role: "assistant" as const,
						parts: (Array.isArray(message.content) ? message.content : []).map(
							partOfBlock,
						),
						stopReason:
							typeof message.stop_reason === "string"
								? message.stop_reason
								: null,
						streamed: (call.responseHeaders?.["content-type"] ?? "").includes(
							"text/event-stream",
						),
					},
				}
			: {}),
		...(isFields(reply.usage) ? { apiUsage: reply.usage } : {}),
		...(reply.error
			? { error: `${reply.error.type}: ${reply.error.message}` }
			: {}),
	};
	if (derivedByCall.size >= DERIVED_KEPT_MOST)
		derivedByCall.delete(derivedByCall.keys().next().value as string);
	derivedByCall.set(key, derived);
	return derived;
}

/** The API's usage in the stream's own words (`usage_metadata`), so cost and cache read it as they read any call's. */
function streamUsageOf(apiUsage: Fields): Fields {
	const read = numberOf(apiUsage.cache_read_input_tokens) ?? 0;
	const written = numberOf(apiUsage.cache_creation_input_tokens) ?? 0;
	return {
		input_tokens: (numberOf(apiUsage.input_tokens) ?? 0) + read + written,
		output_tokens: numberOf(apiUsage.output_tokens) ?? 0,
		input_token_details: { cache_read: read, cache_creation: written },
	};
}

const msBetween = (from: string, to: string | undefined): number | undefined =>
	to === undefined ? undefined : Date.parse(to) - Date.parse(from);

/** What failed the call: the API's error in the reply, a status the API refused with, or the hook's own note. */
function failureOf(
	call: CapturedCallRecord,
	derived: Derived,
): string | undefined {
	if (derived.error)
		return call.status !== undefined && call.status >= 400
			? `${call.status} ${derived.error}`
			: derived.error;
	if (call.status !== undefined && call.status >= 400)
		return `the API answered ${call.status}`;
	return call.error;
}

/** The call's labels kept in its params: the stream's first, then the hook's, each once (FIX10 NEW-13). */
function labelsParam(params: Fields, labels: string[] | undefined) {
	const streamed = Array.isArray(params.labels)
		? params.labels.filter((each): each is string => typeof each === "string")
		: [];
	const joined = [...new Set([...streamed, ...(labels ?? [])])];
	return joined.length ? { labels: joined } : {};
}

function overlayOf(
	base: CallRecord,
	derived: Derived,
	failure: string | undefined,
): CallRecord {
	const { request } = derived;
	const params = (isFields(base.params) ? base.params : {}) as Fields;
	return {
		...base,
		// the API's own words win over the stream's "the run failed": the capture holds the error body
		...(failure ? { state: "failed" as const, error: failure } : {}),
		...(request?.model ? { model: request.model } : {}),
		params: {
			...params,
			...labelsParam(params, derived.labels),
			...(request?.model ? { model: request.model } : {}),
			...(request?.maxTokens === undefined
				? {}
				: { maxTokens: request.maxTokens }),
			...(request?.temperature === undefined
				? {}
				: { temperature: request.temperature }),
		},
		...(request ? { context: request.messages } : {}),
		...(derived.response ? { response: derived.response } : {}),
		...(derived.apiUsage
			? {
					usage: streamUsageOf(derived.apiUsage),
					responseUsage: derived.apiUsage,
				}
			: {}),
	};
}

/** A call only the hook saw: a model call of the run, numbered after the stream's. */
function hookOnlyRecordOf(
	captured: CapturedCall,
	derived: Derived,
	where: { n: number; seq: number; run: RunFacts | undefined },
): CallRecord {
	const call = captured.last;
	const failure = failureOf(call, derived);
	const runStart = where.run?.startedAt ?? call.startedAt;
	const sentMs = msBetween(runStart, call.startedAt);
	const request = derived.request;
	return {
		seq: where.seq,
		kind: "model",
		n: where.n,
		node: call.node ?? "—",
		path: pathOfNamespace([call.checkpointNs ?? ""]).length
			? pathOfNamespace([call.checkpointNs ?? ""])
			: [call.node ?? "—"],
		step: call.step ?? 0,
		...(request?.model ? { model: request.model } : {}),
		params: {
			...labelsParam({}, derived.labels),
			...(request?.model ? { model: request.model } : {}),
			...(request?.maxTokens === undefined
				? {}
				: { maxTokens: request.maxTokens }),
			...(request?.temperature === undefined
				? {}
				: { temperature: request.temperature }),
		},
		context: request?.messages ?? [],
		...(derived.response ? { response: derived.response } : {}),
		...(derived.apiUsage
			? {
					usage: streamUsageOf(derived.apiUsage),
					responseUsage: derived.apiUsage,
				}
			: {}),
		...(sentMs === undefined ? {} : { sentMs }),
		// a plain JSON answer has no first token: its first byte is the whole reply
		...(sentMs !== undefined &&
		call.firstByteAt &&
		derived.response?.streamed === true
			? {
					firstContentMs:
						sentMs + (msBetween(call.startedAt, call.firstByteAt) ?? 0),
				}
			: {}),
		...(sentMs !== undefined && call.doneAt
			? { endedMs: sentMs + (msBetween(call.startedAt, call.doneAt) ?? 0) }
			: {}),
		state: failure ? "failed" : "ended",
		...(failure ? { error: failure } : {}),
		source: "live",
	};
}

/** The run's records, in run order, each model call as read; the calls only the hook saw follow, numbered on from the stream's. */
export function readCallsOf(
	records: RecordsReader,
	run: { graphId: string; name: string },
): ReadCall[] {
	const held = records.runs.factsOf(run);
	// a running run's calls change in place as they stream: read each time
	if (!held?.endedAt) return readCallsNow(records, run, held);
	// G-2: an ended run's calls read once per change of them: its summary, cost, cache and calls each read them, and a
	// recording moves only its own runs
	const stamp = readStampOf(records, held);
	const key = readKeyOf(records, run);
	const kept = keptReads.get(key);
	if (kept?.stamp === stamp) return kept.read;
	const read = readCallsNow(records, run, held);
	keepRead(key, stamp, read);
	return read;
}

/**
 * An ended run's calls read a call at a time, the others let in between, for the next `readCallsOf` to find; one that
 * moved meanwhile is left to it.
 */
export async function readCallsAhead(
	records: RecordsReader,
	run: RunFacts,
	pause: Pause,
): Promise<void> {
	if (!run.endedAt) return;
	const stamp = readStampOf(records, run);
	const key = readKeyOf(records, run);
	if (keptReads.get(key)?.stamp === stamp) return;
	const stream: CallRecord[] = [];
	for (const seq of records.calls.seqsOf(run)) {
		await pause();
		const call = records.calls.at(run, seq);
		if (call) stream.push(call);
	}
	const captured: CapturedCallRecord[] = [];
	for (const id of records.captured.idsOfRun(run.runId)) {
		await pause();
		const call = records.captured.get(id);
		if (!call) continue;
		derivedOf(call);
		captured.push(call);
	}
	await pause();
	if (readStampOf(records, run) !== stamp) return;
	keepRead(key, stamp, readCallsNow(records, run, run, { stream, captured }));
}

const readStampOf = (records: RecordsReader, run: RunFacts): string =>
	[
		records.calls.changeStampOf(run),
		records.captured.changeStampOfRun(run.runId),
		run.startedAt,
		records.forgotten(),
	].join("|");

const readKeyOf = (records: RecordsReader, run: RunRef): string =>
	`${records.project.recordsFolder}\n${run.graphId}/${run.name}`;

function keepRead(key: string, stamp: string, read: ReadCall[]): void {
	keptReads.delete(key);
	keptReads.set(key, { stamp, read });
	if (keptReads.size > READS_KEPT_MOST)
		keptReads.delete(keptReads.keys().next().value as string);
}

/** The runs whose calls were read last, with what they stood at: more than a page shows at once (20 runs, one opened). */
const READS_KEPT_MOST = 48;
const keptReads = new Map<string, { stamp: string; read: ReadCall[] }>();

function readCallsNow(
	records: RecordsReader,
	run: { graphId: string; name: string },
	held: RunFacts | undefined,
	/** Its rows, where they were read already. */
	rows?: { stream: CallRecord[]; captured: CapturedCallRecord[] },
): ReadCall[] {
	const streamCalls = rows?.stream ?? records.calls.of(run);
	// capture off, the common case: no query for captured bodies, the stream's calls as they are
	const joined = records.captured.isAny()
		? joinedCallsOf(records, run, streamCalls, rows?.captured)
		: [];
	const capturedByN = new Map(
		joined.flatMap((call) =>
			call.streamN !== undefined && call.captured
				? [[call.streamN, call.captured] as const]
				: [],
		),
	);
	const nestedRunField = nestedRunOfCall(records, held);
	const read = streamCalls.map((record): ReadCall => {
		if (record.kind !== "model") return { record };
		const captured =
			record.n === undefined ? undefined : capturedByN.get(record.n);
		if (!captured) return { record, joined: "not captured" };
		const derived = derivedOf(captured.last);
		return {
			record: overlayOf(record, derived, failureOf(captured.last, derived)),
			joined: "captured",
			captured,
			request: derived.request,
			...nestedRunField(captured),
		};
	});
	const lastSeq = Math.max(0, ...streamCalls.map((call) => call.seq));
	const lastNumber = Math.max(0, ...streamCalls.map((call) => call.n ?? 0));
	const hookOnly = joined.flatMap((call) =>
		call.streamN === undefined && call.captured ? [call.captured] : [],
	);
	return [
		...read,
		...hookOnly.map((captured, index): ReadCall => {
			const derived = derivedOf(captured.last);
			return {
				record: hookOnlyRecordOf(captured, derived, {
					n: lastNumber + index + 1,
					seq: lastSeq + index + 1,
					run: held,
				}),
				joined: "seen by the hook only",
				captured,
				request: derived.request,
				...nestedRunField(captured),
			};
		}),
	];
}

/**
 * L-6: a captured call's nested run, read once per invocation: the run of the entry the hook saw make it, when that run is
 * not the one read (a root entry joining a server run is that run).
 */
function nestedRunOfCall(
	records: RecordsReader,
	held: Pick<RunFacts, "runId"> | undefined,
): (captured: CapturedCall) => Pick<ReadCall, "nestedRun"> {
	const byEntry = new Map<string, string | undefined>();
	const addressOf = (entry: string) => {
		const runId = records.entries.get(entry)?.runId;
		const run =
			runId && runId !== held?.runId ? records.runs.ofRunId(runId) : undefined;
		return run && `${run.graphId}/${run.name}`;
	};
	return (captured) => {
		const { entry } = captured.last;
		if (!entry) return {};
		if (!byEntry.has(entry)) byEntry.set(entry, addressOf(entry));
		const nestedRun = byEntry.get(entry);
		return nestedRun ? { nestedRun } : {};
	};
}

/** The API's own error for the run's first failed call that the capture explains (`400 invalid_request_error: …`), else undefined. */
export function apiErrorOf(
	records: RecordsReader,
	run: { graphId: string; name: string },
): string | undefined {
	for (const call of readCallsOf(records, run)) {
		if (!call.captured || call.record.state !== "failed") continue;
		const derived = derivedOf(call.captured.last);
		if (derived.error) return failureOf(call.captured.last, derived);
	}
	return undefined;
}

/** What a run's calls stand at: its stream calls, its captured calls, and whether it ended. */
export const callsStampOf = (records: RecordsReader, run: RunFacts): string =>
	[
		records.forgotten(),
		records.calls.changeStampOf(run),
		records.captured.changeStampOfRun(run.runId),
		run.status,
		run.endedAt ?? "",
	].join("|");
