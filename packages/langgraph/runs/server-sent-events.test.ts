// The SSE parser reads the same events whether lines end in CRLF or LF, a chunk split anywhere (see-graph#D36).
import { expect, test } from "bun:test";
import { serverSentEventsOf } from "./server-sent-events";

function bodyOf(chunks: string[]): ReadableStream<Uint8Array> {
	const encoder = new TextEncoder();
	return new ReadableStream({
		start(controller) {
			for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
			controller.close();
		},
	});
}

async function eventsOf(chunks: string[]) {
	const events = [];
	for await (const event of serverSentEventsOf(bodyOf(chunks)))
		events.push(event);
	return events;
}

const stream = [
	"event: metadata",
	'data: {"run_id":"r1"}',
	"id: 1",
	"",
	": heartbeat",
	"",
	"event: updates|publish:abc",
	'data: {"post":{}}',
	"id: 2",
	"",
];
const expected = [
	{ id: "1", event: "metadata", data: '{"run_id":"r1"}' },
	{ id: "2", event: "updates|publish:abc", data: '{"post":{}}' },
];

test("lines ended by LF", async () => {
	expect(await eventsOf([stream.join("\n")])).toEqual(expected);
});

test("lines ended by CRLF, a chunk split between CR and LF", async () => {
	const text = stream.join("\r\n");
	const split = text.indexOf("\r\n") + 1;
	expect(await eventsOf([text.slice(0, split), text.slice(split)])).toEqual(
		expected,
	);
});
