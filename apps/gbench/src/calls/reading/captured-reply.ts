// A captured call's response read as the message it carries (capture-hook#D24): its raw bytes decompressed as its
// `content-encoding` says, then read by the Messages API reader the labs' sends use.
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";
import { AnthropicMessages, type ReadMessage } from "@graph-bench/anthropic";
import type { CapturedCallRecord } from "../../records/reader";

const decompressors: Record<string, (bytes: Uint8Array) => Uint8Array> = {
	gzip: gunzipSync,
	deflate: inflateSync,
	br: brotliDecompressSync,
};

/** The response's bytes as the API sent them, decompressed as `content-encoding` says; undefined when the hook caught none or they are cut short. */
function decodedBodyOf(
	call: CapturedCallRecord,
): Uint8Array | undefined | "cut short" {
	if (!call.responseBody) return undefined;
	const encoding = call.responseHeaders?.["content-encoding"]?.toLowerCase();
	let bytes: Uint8Array = call.responseBody;
	try {
		const decompress = encoding ? decompressors[encoding] : undefined;
		if (decompress) bytes = decompress(bytes);
	} catch {
		return "cut short";
	}
	return bytes;
}

/** The response's message, usage and error; an answer the hook caught no bytes of reads as having no message. */
export function capturedReplyOf(call: CapturedCallRecord): ReadMessage {
	const bytes = decodedBodyOf(call);
	if (bytes === undefined) return {};
	if (bytes === "cut short")
		return {
			error: { type: "api_error", message: "the response is cut short" },
		};
	return AnthropicMessages.read(
		bytes,
		call.responseHeaders?.["content-type"] ?? "",
	);
}

const MESSAGE_ID = /"id"s*:s*"([^"]+)"/;
/** How much of a response's start holds the message's id: the first `message_start` event, or a plain message's first field. */
const MESSAGE_ID_SEARCH_BYTES = 4_000;

/** The message id the API gave the response (`msg_…`), which the stream's call carries too; undefined when it cannot be found. */
export function capturedMessageIdOf(
	call: CapturedCallRecord,
): string | undefined {
	const bytes = decodedBodyOf(call);
	if (bytes === undefined || bytes === "cut short") return undefined;
	const start = Buffer.from(
		bytes.subarray(0, MESSAGE_ID_SEARCH_BYTES),
	).toString("utf8");
	return MESSAGE_ID.exec(start)?.[1];
}
