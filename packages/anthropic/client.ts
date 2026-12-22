import { STREAM_IDLE_LIMIT_MS } from "./consts";

const DEFAULT_BASE_URL = "https://api.anthropic.com";
// D10: inserted right after the body's opening `{`, outside every block, so the rest of the body is sent as given.
const STREAM_FIELD = '"stream":true,';

export type SendOptions = {
	/** The `x-api-key` header, from the caller at each send; never stored, printed or logged. */
	apiKey?: string;
	/** Where `/v1/messages` is sent; https://api.anthropic.com when not given. */
	baseUrl?: string;
	/** The `anthropic-version` header. */
	version: string;
	/** The `anthropic-beta` header's values, when any. */
	betas?: string[];
	/** Called once, when the answer's first content arrives. */
	onFirstContent?: () => void;
	/** Called when the API asks to slow down (429, 529) and the send waits to go again, this long: its `retry-after`, or the
	 * client's own backoff where it gave none. */
	onLimited?: (waitMs: number, why: "retry-after" | "backoff") => void;
	/** No byte for this long ends the send; `STREAM_IDLE_LIMIT_MS` when not given. */
	idleLimitMs?: number;
};

export type Answer = {
	/** The HTTP status; 0 when no answer came (the connection failed). */
	status: number;
	/** The message assembled from the stream (`content`, `stop_reason`, …), when it began. */
	message?: unknown;
	/** The message's usage: `message_start`'s, updated by `message_delta`'s. */
	usage?: unknown;
	error?: { type: string; message: string };
	/** No connection was made: nothing can have been billed. */
	notConnected?: true;
	/** A refusal's `retry-after`, in milliseconds, when it gave one. */
	retryAfterMs?: number;
	/** Epoch milliseconds: sent, first content (null when none came), ended. */
	timing: { sent: number; firstContent: number | null; ended: number };
};

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields =>
	typeof value === "object" && value !== null && !Array.isArray(value);

function headersOf(options: SendOptions): Record<string, string> {
	const headers: Record<string, string> = {
		"content-type": "application/json",
		"anthropic-version": options.version,
	};
	if (options.apiKey) headers["x-api-key"] = options.apiKey;
	if (options.betas?.length)
		headers["anthropic-beta"] = options.betas.join(",");
	return headers;
}

function streamedBodyOf(body: string): string {
	return body.startsWith("{") ? `{${STREAM_FIELD}${body.slice(1)}` : body;
}

function errorOf(
	value: unknown,
	fallback: string,
): { type: string; message: string } {
	const error = isFields(value) && isFields(value.error) ? value.error : {};
	return {
		type: typeof error.type === "string" ? error.type : "api_error",
		message: typeof error.message === "string" ? error.message : fallback,
	};
}

/** The message as the stream's events build it. */
class StreamedMessage {
	message: Fields | undefined;
	error: { type: string; message: string } | undefined;
	/** `message_stop` came: the stream ended whole. */
	stopped = false;
	private partial = new Map<number, string>();

	apply(event: Fields): boolean {
		switch (event.type) {
			case "message_start":
				this.message = isFields(event.message)
					? { ...event.message, content: [] }
					: {};
				return false;
			case "content_block_start":
				this.contentOf()[Number(event.index)] = {
					...(event.content_block as Fields),
				};
				return false;
			case "content_block_delta":
				this.applyDelta(
					Number(event.index),
					isFields(event.delta) ? event.delta : {},
				);
				return true;
			case "content_block_stop":
				this.closeBlock(Number(event.index));
				return false;
			case "message_delta":
				this.applyMessageDelta(event);
				return false;
			case "message_stop":
				this.stopped = true;
				return false;
			case "error":
				this.error = errorOf(event, "the stream ended on an error");
				return false;
			default:
				return false;
		}
	}

	private contentOf(): Fields[] {
		this.message ??= { content: [] };
		return this.message.content as Fields[];
	}

	private applyDelta(index: number, delta: Fields): void {
		const block = this.contentOf()[index] ?? {};
		this.contentOf()[index] = block;
		const appended = (key: string, piece: unknown) => {
			block[key] =
				`${typeof block[key] === "string" ? block[key] : ""}${String(piece ?? "")}`;
		};
		if (delta.type === "text_delta") appended("text", delta.text);
		else if (delta.type === "thinking_delta")
			appended("thinking", delta.thinking);
		else if (delta.type === "signature_delta")
			block.signature = delta.signature;
		else if (delta.type === "input_json_delta")
			this.partial.set(
				index,
				`${this.partial.get(index) ?? ""}${String(delta.partial_json ?? "")}`,
			);
	}

	private closeBlock(index: number): void {
		const json = this.partial.get(index);
		const block = this.contentOf()[index];
		if (json === undefined || !block) return;
		try {
			block.input = json === "" ? {} : JSON.parse(json);
		} catch {
			block.input = json;
		}
	}

	private applyMessageDelta(event: Fields): void {
		this.message ??= { content: [] };
		if (isFields(event.delta)) Object.assign(this.message, event.delta);
		if (isFields(event.usage))
			this.message.usage = {
				...(isFields(this.message.usage) ? this.message.usage : {}),
				...event.usage,
			};
	}
}

/** The `data:` payload of one server-sent event frame, as the event it carries; none when it is not JSON. */
function eventOfFrame(frame: string): Fields | undefined {
	const data = frame
		.split(/\r?\n/)
		.filter((line) => line.startsWith("data:"))
		.map((line) => line.slice(5).trimStart())
		.join("\n");
	if (!data) return undefined;
	try {
		const event = JSON.parse(data);
		return isFields(event) ? event : undefined;
	} catch {
		// a frame that is not JSON carries nothing of the message
		return undefined;
	}
}

const FRAME_END = /\r?\n\r?\n/;

/** Each `data:` payload of a server-sent event stream, as its frames complete. */
async function* eventsOf(
	body: ReadableStream<Uint8Array>,
	onBytes: () => void,
): AsyncGenerator<Fields> {
	const decoder = new TextDecoder();
	let pending = "";
	for await (const chunk of body) {
		onBytes();
		pending += decoder.decode(chunk, { stream: true });
		const frames = pending.split(FRAME_END);
		pending = frames.pop() ?? "";
		for (const frame of frames) {
			const event = eventOfFrame(frame);
			if (event) yield event;
		}
	}
}

/** A timer that aborts when no byte came for `limitMs`, restarted at each byte. */
function idleWatch(limitMs: number) {
	const controller = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	const restart = () => {
		clearTimeout(timer);
		timer = setTimeout(() => controller.abort(), limitMs);
	};
	restart();
	return {
		signal: controller.signal,
		restart,
		stop: () => clearTimeout(timer),
		idled: () => controller.signal.aborted,
	};
}

const idleError = (limitMs: number) => ({
	type: "timeout_error",
	message: `no answer from the API for ${limitMs / 1000} s: the send was ended`,
});

const thrownError = (error: unknown) => ({
	type: "connection_error",
	message: error instanceof Error ? error.message : String(error),
});

/** A 429 (rate limit) or 529 (overloaded) is sent again, at most this many times; a refused send costs nothing. */
const RETRIES = 3;
const RETRY_WAIT_MOST_MS = 60_000;
const retried = (answer: Answer) =>
	answer.status === 429 || answer.status === 529;

/** Sends limited together never go again together (T123): each waits up to a quarter more, at least this much more. */
const JITTER_LEAST_MS = 250;

/** `POST <base>/v1/messages`, streamed; a rate-limited send waits its `retry-after` (else 2, 4, 8 s), jittered, and goes
 * again. */
async function send(body: string, options: SendOptions): Promise<Answer> {
	for (let attempt = 0; ; attempt++) {
		const answer = await sentOnce(body, options);
		if (!retried(answer) || attempt === RETRIES) return answer;
		const asked = answer.retryAfterMs ?? 2_000 * 2 ** attempt;
		const waitMs = Math.round(
			Math.min(
				asked + Math.random() * Math.max(JITTER_LEAST_MS, asked / 4),
				RETRY_WAIT_MOST_MS,
			),
		);
		options.onLimited?.(
			waitMs,
			answer.retryAfterMs === undefined ? "backoff" : "retry-after",
		);
		await new Promise((resolve) => setTimeout(resolve, waitMs));
	}
}

/** How Bun and Node say that a connection was never made. */
const NOT_CONNECTED = new Set([
	"ConnectionRefused",
	"FailedToOpenSocket",
	"ECONNREFUSED",
	"ENOTFOUND",
]);

/** One `POST`; the key and base URL from the caller (D10); every wait bounded. */
async function sentOnce(body: string, options: SendOptions): Promise<Answer> {
	const limitMs = options.idleLimitMs ?? STREAM_IDLE_LIMIT_MS;
	const watch = idleWatch(limitMs);
	const began = Date.now();
	try {
		return await sent(body, options, watch, limitMs);
	} catch (error) {
		// rule 5: whatever ends a send comes back as an answer, never a throw
		return {
			status: 0,
			error: watch.idled() ? idleError(limitMs) : thrownError(error),
			timing: { sent: began, firstContent: null, ended: Date.now() },
		};
	} finally {
		watch.stop();
	}
}

async function sent(
	body: string,
	options: SendOptions,
	watch: ReturnType<typeof idleWatch>,
	limitMs: number,
): Promise<Answer> {
	const base = (options.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "");
	const sent = Date.now();
	let firstContent: number | null = null;
	const timing = () => ({ sent, firstContent, ended: Date.now() });
	let response: Response;
	try {
		response = await fetch(`${base}/v1/messages`, {
			method: "POST",
			headers: headersOf(options),
			body: streamedBodyOf(body),
			signal: watch.signal,
		});
	} catch (error) {
		return {
			status: 0,
			error: watch.idled()
				? idleError(limitMs)
				: {
						type: "connection_error",
						message: error instanceof Error ? error.message : String(error),
					},
			...(NOT_CONNECTED.has(String((error as { code?: unknown })?.code))
				? { notConnected: true }
				: {}),
			timing: timing(),
		};
	}
	watch.restart();
	if (!response.ok || !response.body) {
		const text = await response.text();
		let parsed: unknown = null;
		try {
			parsed = JSON.parse(text);
		} catch {}
		const retryAfter = Number(response.headers.get("retry-after") ?? NaN);
		return {
			status: response.status,
			error: errorOf(parsed, text || response.statusText),
			...(Number.isFinite(retryAfter) && retryAfter >= 0
				? { retryAfterMs: retryAfter * 1_000 }
				: {}),
			timing: timing(),
		};
	}
	const streamed = new StreamedMessage();
	let ended: { type: string; message: string } | undefined;
	try {
		for await (const event of eventsOf(response.body, watch.restart)) {
			if (streamed.apply(event) && firstContent === null) {
				firstContent = Date.now();
				options.onFirstContent?.();
			}
		}
	} catch (thrown) {
		ended = watch.idled() ? idleError(limitMs) : thrownError(thrown);
	}
	const message = streamed.message;
	const error =
		ended ??
		streamed.error ??
		(streamed.stopped
			? undefined
			: {
					type: "connection_error",
					message: "the stream ended before message_stop",
				});
	return {
		status: response.status,
		...(message ? { message, usage: message.usage } : {}),
		...(error ? { error } : {}),
		timing: timing(),
	};
}

export const AnthropicClient = { send };

/** A message the bench holds the bytes of (a captured call's response), assembled as a send assembles its own. */
export type ReadMessage = {
	/** The message (`content`, `stop_reason`, …), when the bytes held one. */
	message?: unknown;
	/** The message's usage: `message_start`'s, updated by `message_delta`'s. */
	usage?: unknown;
	error?: { type: string; message: string };
};

/** Reads response bytes, already decompressed: a server-sent event stream as a send reads it, or a plain JSON message or error. */
function readMessage(bytes: Uint8Array, contentType: string): ReadMessage {
	if (!contentType.includes("text/event-stream")) return plainMessage(bytes);
	const streamed = new StreamedMessage();
	for (const frame of new TextDecoder().decode(bytes).split(FRAME_END)) {
		const event = eventOfFrame(frame);
		if (event) streamed.apply(event);
	}
	const error =
		streamed.error ??
		(streamed.stopped
			? undefined
			: {
					type: "connection_error",
					message: "the stream ended before message_stop",
				});
	return {
		...(streamed.message
			? { message: streamed.message, usage: streamed.message.usage }
			: {}),
		...(error ? { error } : {}),
	};
}

function plainMessage(bytes: Uint8Array): ReadMessage {
	let parsed: unknown = null;
	try {
		parsed = JSON.parse(new TextDecoder().decode(bytes));
	} catch {
		return {
			error: { type: "api_error", message: "the response is not JSON" },
		};
	}
	if (isFields(parsed) && parsed.type === "error")
		return { error: errorOf(parsed, "the API answered an error") };
	return isFields(parsed) ? { message: parsed, usage: parsed.usage } : {};
}

export const AnthropicMessages = { read: readMessage };
