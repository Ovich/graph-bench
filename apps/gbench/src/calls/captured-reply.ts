// A captured call's response read as the message it carries (capture-hook#D24): its raw bytes decompressed as its
// `content-encoding` says, then read by the Messages API reader the labs' sends use.
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";
import { AnthropicMessages, type ReadMessage } from "@graph-bench/anthropic";
import type { CapturedCallRecord } from "../records";

const decompressors: Record<string, (bytes: Uint8Array) => Uint8Array> = {
	gzip: gunzipSync,
	deflate: inflateSync,
	br: brotliDecompressSync,
};

/** The response's message, usage and error; an answer the hook caught no bytes of reads as having no message. */
export async function capturedReplyOf(
	call: CapturedCallRecord,
): Promise<ReadMessage> {
	if (!call.responseBody) return {};
	const encoding = call.responseHeaders?.["content-encoding"]?.toLowerCase();
	let bytes: Uint8Array = call.responseBody;
	try {
		const decompress = encoding ? decompressors[encoding] : undefined;
		if (decompress) bytes = decompress(bytes);
	} catch {
		return {
			error: { type: "api_error", message: "the response is cut short" },
		};
	}
	return AnthropicMessages.read(
		bytes,
		call.responseHeaders?.["content-type"] ?? "",
	);
}
