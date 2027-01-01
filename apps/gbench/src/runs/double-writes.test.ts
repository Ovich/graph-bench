// A double write is told of two calls, never of one: a nested run's call is held by the run that called it too.
import { expect, test } from "bun:test";
import { CacheReading } from "../cache/reading";
import { NOW } from "../calls/capture-fixture-files";
import type { Records } from "../records";
import { nestedProject } from "./nested-run.fixture";

const REQUEST = JSON.stringify({
	model: "claude-haiku-5-5",
	max_tokens: 64,
	system: [
		{ type: "text", text: "Be brief.", cache_control: { type: "ephemeral" } },
	],
	messages: [{ role: "user", content: [{ type: "text", text: "hi" }] }],
});
const WROTE = Buffer.from(
	[
		`event: message_start\ndata: ${JSON.stringify({ type: "message_start", message: { id: "m", role: "assistant", content: [], usage: { input_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 4000, output_tokens: 1 } } })}\n\n`,
		'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":5}}\n\n',
		'event: message_stop\ndata: {"type":"message_stop"}\n\n',
	].join(""),
);

const cachesOf = (records: Records) =>
	["intake", "profile_reading"].map((graphId) => {
		const [run] = records.runs.list({ graphId, limit: 1 });
		if (!run) throw new Error(`no run of ${graphId}`);
		return CacheReading.ofRun({ records }, run);
	});

test("a call held by the run that made it and by the one that called that run is one write, never two in parallel", () => {
	const { records } = nestedProject([{ request: REQUEST, body: WROTE }]);
	for (const cache of cachesOf(records)) {
		expect(cache.calls).toMatchObject([
			{
				outcome: "written",
				cause: "first write of this prefix",
				written: 4_000,
			},
		]);
		expect(cache.doubleWrites).toEqual([]);
	}
});

test("two calls of a nested run writing the same prefix in parallel are one double write, in both runs", () => {
	const sent = { request: REQUEST, body: WROTE };
	const { records } = nestedProject([
		{ ...sent, at: NOW - 900 },
		{ ...sent, at: NOW - 899 },
	]);
	for (const cache of cachesOf(records)) {
		expect(cache.calls.map(({ outcome }) => outcome)).toEqual([
			"written",
			"double write",
		]);
		expect(cache.doubleWrites).toMatchObject([
			{ calls: ["0001", "0002"], prefixTokens: 4_000, writtenTwice: 4_000 },
		]);
	}
});
