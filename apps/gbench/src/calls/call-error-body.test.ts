// A call the API refused shows the API's own error, `<status> <type>: <message>`, wherever the call and its run are read
// (fix-call-error-body): the stream only says "the run failed", the captured response body says why.
import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { Calls } from ".";
import {
	callLines,
	folderWith,
	NOW,
	runWithModelCalls,
	tagsOf,
} from "./capture-fixture-files";
import { CallReading } from "./reading";

const REFUSAL = JSON.stringify({
	type: "error",
	error: {
		type: "invalid_request_error",
		message: "The compiled grammar is too large. Simplify your tool schemas.",
	},
});
const WORDS =
	"400 invalid_request_error: The compiled grammar is too large. Simplify your tool schemas.";

/** A run whose one call the stream saw fail with the run's generic error, and the hook caught the API's answer. */
function refusedRun(response: {
	status: number;
	contentType: string;
	body: string;
}) {
	const folder = folderWith();
	const run = runWithModelCalls(folder.records, ["plan"]);
	folder.records.calls.update(run, 1, {
		state: "failed",
		error: "the run failed",
	});
	writeFileSync(
		folder.file(7),
		`${callLines(7, 1, NOW - 900, tagsOf("plan"), {
			request: JSON.stringify({ model: "m", max_tokens: 9, stream: true }),
			status: response.status,
			contentType: response.contentType,
			body: Buffer.from(response.body),
		}).join("\n")}\n`,
	);
	Calls.captured.readNow(folder.records, folder.intake);
	return { ...folder, run };
}

test("a 400 with a JSON error body: the call and the run say the API's error, not 'the run failed'", () => {
	const { records, run } = refusedRun({
		status: 400,
		contentType: "application/json",
		body: REFUSAL,
	});
	const [call] = CallReading.read(records, run);
	expect(call?.record.state).toBe("failed");
	expect(call?.record.error).toBe(WORDS);
	expect(CallReading.apiError(records, run)).toBe(WORDS);
	const rows = CallReading.rows({ records }, run);
	expect(rows[0]?.error).toBe(WORDS);
	expect(CallReading.detail({ records }, run, 1)?.row.error).toBe(WORDS);
});

test("a stream that ends on an error event: the call says the API's error", () => {
	const stream = [
		'event: message_start\ndata: {"type":"message_start","message":{"id":"m1","role":"assistant","content":[],"usage":{"input_tokens":3}}}\n\n',
		`event: error\ndata: ${JSON.stringify({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } })}\n\n`,
	].join("");
	const { records, run } = refusedRun({
		status: 200,
		contentType: "text/event-stream",
		body: stream,
	});
	const [call] = CallReading.read(records, run);
	expect(call?.record.error).toBe("overloaded_error: Overloaded");
	expect(CallReading.apiError(records, run)).toBe(
		"overloaded_error: Overloaded",
	);
});

test("a call that ended well keeps its state: no error invented", () => {
	const { records, run } = refusedRun({
		status: 200,
		contentType: "application/json",
		body: JSON.stringify({
			id: "m2",
			type: "message",
			role: "assistant",
			content: [{ type: "text", text: "ok" }],
			stop_reason: "end_turn",
			usage: { input_tokens: 1, output_tokens: 1 },
		}),
	});
	expect(CallReading.apiError(records, run)).toBeUndefined();
});
