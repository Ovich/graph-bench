// A recorded call as a lab starts from it (call-labs#D11, #D34): found in the records, its request as captured, else
// rebuilt from its stream or its state.

import type { CallCapture } from "@graph-bench/contracts";
import {
	type ChatLanguage,
	ChatRequest,
	type Message,
} from "@graph-bench/langgraph";
import { CallReading, type CapturedCall } from "../../calls/reading";
import {
	type CallRecord,
	latestRunOf,
	type RunRow,
} from "../../records/reader";
import { spansOfBody } from "./captured-body-spans";
import {
	DECODED_LOSSES,
	LAB_FROM_STATE,
	LAB_FROM_STREAM,
	MISSING_IN_REQUEST,
} from "./consts";
import { type CallAddress, callNumber } from "./lab-addresses";
import type { LabReadContext } from "./lab-context";
import { filesOfBody, type WrittenBody } from "./lab-files";

/** A call the records hold, its run and graph language. */
export interface FoundCall {
	address: string;
	run: RunRow;
	/** The call as read: the stream's record, overlaid by its capture when the hook saw it. */
	call: CallRecord;
	/** What the hook captured of it; its request bytes are the lab's start. */
	captured?: CapturedCall;
	language: ChatLanguage;
}

/** `research_py/r1/0004` (or `@last` for the run) → the call the records hold, or why not. */
export function foundCall(
	context: LabReadContext,
	address: CallAddress,
): FoundCall | string {
	const run =
		address.run === "@last"
			? latestRunOf(context, address.graphId)
			: context.records.runs.get({
					graphId: address.graphId,
					name: address.run,
				});
	if (!run) return `no run ${address.graphId}/${address.run}`;
	const read = CallReading.read(context.records, run).find(
		(each) => each.record.kind === "model" && each.record.n === address.n,
	);
	const call = read?.record;
	const callText = `${address.graphId}/${run.name}/${callNumber(address.n)}`;
	if (!call) return `no model call ${callText}`;
	const language =
		context.records.graphs.languageOf(address.graphId) === "js"
			? "js"
			: "python";
	return {
		address: callText,
		run,
		call,
		...(read?.captured ? { captured: read.captured } : {}),
		language,
	};
}

/** The call's params as the stream carried them (G3-D14). */
export function paramsOf(call: CallRecord) {
	const params = (call.params ?? {}) as {
		model?: string | null;
		maxTokens?: number | null;
		temperature?: number | null;
	};
	return {
		model: params.model ?? call.model ?? "",
		maxTokens: params.maxTokens ?? null,
		temperature: params.temperature ?? null,
	};
}

/** The call's request rebuilt (call-labs#D11, #D34): from its raw input, else from its decoded messages, said. */
export function rebuiltOf(
	found: FoundCall,
):
	| { written: WrittenBody; note?: string; capture?: CallCapture; exact?: true }
	| undefined {
	const { call, language } = found;
	const sent = found.captured?.last.requestBody;
	if (sent) {
		// capture-hook#D9: the bytes as sent are the lab's recorded body, each block found in them where it is
		return {
			written: writtenOfRequest(Buffer.from(sent)),
			exact: true,
			capture: "exact",
		};
	}
	const raw = Array.isArray(call.rawInput) ? call.rawInput : undefined;
	const decoded = Array.isArray(call.context)
		? (call.context as Message[])
		: [];
	if (!raw && (call.source === "state" || decoded.length === 0))
		return undefined;
	const capture = call.source === "state" ? "state" : "stream";
	const lacksWords = capture === "state" ? LAB_FROM_STATE : LAB_FROM_STREAM;
	const rebuilt = raw
		? ChatRequest.anthropicBodyOf(raw, paramsOf(call), language)
		: ChatRequest.anthropicBodyOfDecoded(decoded, paramsOf(call), language);
	const body = Buffer.from(rebuilt.body, "utf8");
	const spanned = { body, spans: rebuilt.spans };
	return {
		written: { ...spanned, files: filesOfBody(spanned) },
		note: raw ? lacksWords : `${lacksWords}; ${DECODED_LOSSES}`,
		capture,
	};
}

/** The body as a lab's files, each block found where it is (capture-hook#D9). */
export function writtenOfRequest(body: Buffer): WrittenBody {
	const spanned = { body, spans: spansOfBody(body) };
	return { ...spanned, files: filesOfBody(spanned, MISSING_IN_REQUEST) };
}
