// An Agent Server's `text/event-stream` opened with `node:http`, not `fetch`: under Bun, `fetch` hands back a large
// frame's head and holds its tail until more bytes arrive, so an event followed by silence (an unstreamed call's
// start) was read only with the next one. `node:http` gives each read as it lands. Each stream on a connection of its
// own, never one kept from an earlier stream: a kept one the server closed while idle fails the POST before any answer
// (ECONNRESET), and a POST that may have started a run is never sent again. A `localhost` URL reaches the server on
// either loopback, as `fetch` does: `node:http` takes the one address the system names first (only 127.0.0.1 on a Linux
// with no IPv6 address), so a connection refused there, which sent nothing, is tried again at the literal loopbacks.
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";

export interface OpenedEventStream {
	status: number;
	/** The run the server made, from `Content-Location` (`…/runs/<id>`), sent before the stream's first byte. */
	contentLocation?: string;
	body: ReadableStream<Uint8Array>;
}

/** The response's body as a web stream; cancelling it closes the connection. */
function bodyOf(response: IncomingMessage): ReadableStream<Uint8Array> {
	return new ReadableStream<Uint8Array>({
		start(controller) {
			let settled = false;
			const settle = (error?: Error) => {
				if (settled) return;
				settled = true;
				if (error) controller.error(error);
				else controller.close();
			};
			response.on("data", (chunk: Buffer) => {
				if (!settled) controller.enqueue(new Uint8Array(chunk));
			});
			response.on("end", () => settle());
			response.on("error", (error) => settle(error));
			// a connection closed before the end (the server stopped, the reader aborted) is an error, as with fetch
			response.on("close", () =>
				settle(
					response.complete
						? undefined
						: new Error("the stream closed before its end"),
				),
			);
		},
		cancel() {
			response.destroy();
		},
	});
}

/** Opens the stream; rejects when the server cannot be reached or the signal aborts before it answers. */
export async function openEventStream(
	url: string,
	init: EventStreamInit,
): Promise<OpenedEventStream> {
	const hosts = new URL(url).hostname === "localhost" ? LOOPBACKS : [];
	try {
		return await openAt(url, init);
	} catch (error) {
		let lastError = error;
		for (const host of hosts) {
			if (!isRefused(lastError)) break;
			const literal = new URL(url);
			literal.hostname = host;
			try {
				return await openAt(literal.toString(), init, new URL(url).host);
			} catch (next) {
				lastError = next;
			}
		}
		throw lastError;
	}
}

interface EventStreamInit {
	method: string;
	headers: Record<string, string>;
	body?: string;
	signal?: AbortSignal;
}

const LOOPBACKS = ["[::1]", "127.0.0.1"];

/** Refused before any byte went: nothing was sent, so another address may be tried. */
const isRefused = (error: unknown): boolean =>
	(error as { code?: string } | undefined)?.code === "ECONNREFUSED";

/** The stream at that URL; `host` the Host header the URL was given with, when the URL names a literal loopback instead. */
function openAt(
	url: string,
	init: EventStreamInit,
	host?: string,
): Promise<OpenedEventStream> {
	const send = url.startsWith("https:") ? httpsRequest : httpRequest;
	const headers = host ? { ...init.headers, host } : init.headers;
	return new Promise((resolve, reject) => {
		if (init.signal?.aborted) {
			reject(init.signal.reason);
			return;
		}
		const sent = send(
			url,
			{ method: init.method, headers, agent: false },
			(response) => {
				const contentLocation = response.headers["content-location"];
				resolve({
					status: response.statusCode ?? 0,
					...(contentLocation ? { contentLocation } : {}),
					body: bodyOf(response),
				});
			},
		);
		const abort = () =>
			sent.destroy(
				init.signal?.reason instanceof Error
					? init.signal.reason
					: new Error("aborted"),
			);
		init.signal?.addEventListener("abort", abort, { once: true });
		sent.on("close", () => init.signal?.removeEventListener("abort", abort));
		sent.on("error", reject);
		sent.end(init.body);
	});
}
