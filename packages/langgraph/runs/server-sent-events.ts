// A `text/event-stream` read into its events, lines ended by CRLF, LF or CR (the SSE spec; JS and Python servers differ).

export interface ServerSentEvent {
	id?: string;
	event: string;
	data: string;
}

/** Splits a text into its lines, keeping the unfinished tail; a CR at the very end waits for a possible LF. */
function completeLines(buffered: string): { lines: string[]; rest: string } {
	const lines: string[] = [];
	let start = 0;
	for (let at = 0; at < buffered.length; at++) {
		const char = buffered[at];
		if (char !== "\n" && char !== "\r") continue;
		if (char === "\r" && at === buffered.length - 1) break;
		lines.push(buffered.slice(start, at));
		if (char === "\r" && buffered[at + 1] === "\n") at++;
		start = at + 1;
	}
	return { lines, rest: buffered.slice(start) };
}

class EventBeingRead {
	id?: string;
	event = "message";
	data: string[] = [];

	/** Takes one field line; a comment (`:`, a heartbeat) changes nothing. */
	take(line: string): void {
		if (line.startsWith(":")) return;
		const colon = line.indexOf(":");
		const field = colon < 0 ? line : line.slice(0, colon);
		const raw = colon < 0 ? "" : line.slice(colon + 1);
		const value = raw.startsWith(" ") ? raw.slice(1) : raw;
		if (field === "event") this.event = value;
		else if (field === "data") this.data.push(value);
		else if (field === "id") this.id = value;
	}

	/** The event a blank line dispatches; none when no data came. */
	dispatched(): ServerSentEvent | undefined {
		if (this.data.length === 0) return undefined;
		return {
			...(this.id === undefined ? {} : { id: this.id }),
			event: this.event,
			data: this.data.join("\n"),
		};
	}
}

export async function* serverSentEventsOf(
	body: ReadableStream<Uint8Array>,
): AsyncIterable<ServerSentEvent> {
	const decoder = new TextDecoder();
	let buffered = "";
	let reading = new EventBeingRead();
	for await (const chunk of body) {
		buffered += decoder.decode(chunk, { stream: true });
		const { lines, rest } = completeLines(buffered);
		buffered = rest;
		for (const line of lines) {
			if (line !== "") {
				reading.take(line);
				continue;
			}
			const event = reading.dispatched();
			reading = new EventBeingRead();
			if (event) yield event;
		}
	}
	const last = reading.dispatched();
	if (last) yield last;
}
