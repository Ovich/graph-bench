// Cost and cache read a captured call's own usage and real cache markers (capture-hook#D8, US5): the stream's call and its
// capture are one call, priced and marked from what the API reported and what went out.
import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { Calls } from "../calls";
import {
	callLines,
	folderWith,
	NOW,
	runWithModelCalls,
	tagsOf,
} from "../calls/capture-fixture-files";
import { Cost } from "../cost";
import type { Records } from "../records";
import { nestedProject } from "../runs/nested-run.fixture";
import { Cache } from ".";

const REQUEST = {
	model: "claude-haiku-5-5",
	max_tokens: 64,
	system: [
		{
			type: "text",
			text: "Be brief.",
			cache_control: { type: "ephemeral", ttl: "1h" },
		},
	],
	messages: [
		{
			role: "user",
			content: [
				{ type: "text", text: "hi", cache_control: { type: "ephemeral" } },
			],
		},
	],
};
const ANSWER = [
	`event: message_start\ndata: ${JSON.stringify({ type: "message_start", message: { id: "m", role: "assistant", content: [], usage: { input_tokens: 10, cache_read_input_tokens: 900, cache_creation_input_tokens: 0, output_tokens: 1 } } })}\n\n`,
	'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":5}}\n\n',
	'event: message_stop\ndata: {"type":"message_stop"}\n\n',
].join("");

function runWithCapturedThink() {
	const folder = folderWith();
	const run = runWithModelCalls(folder.records, ["think"]);
	writeFileSync(
		folder.file(5),
		`${callLines(5, 1, NOW - 900, tagsOf("think"), { request: JSON.stringify(REQUEST), body: Buffer.from(ANSWER) }).join("\n")}\n`,
	);
	return { ...folder, run };
}

test("a captured call is priced and counted from the usage the API reported", () => {
	const { records, run, intake } = runWithCapturedThink();
	Calls.captured.readNow(records, intake);
	const held = records.runs.get(run);
	if (!held) throw new Error("no run");
	const context = { records };
	const cost = Cost.ofRun(context, held);
	expect(cost.cost).not.toBeNull();
	expect(cost.cost).toBeGreaterThan(0);
	const [call] = Cache.ofRun(context, held).calls;
	expect(call).toMatchObject({
		call: "0001",
		outcome: "read",
		read: 900,
		plain: 10,
		written: 0,
	});
});

test("the cache marks are the request's real cache_control positions, with their ttl", () => {
	const { records, run, intake } = runWithCapturedThink();
	Calls.captured.readNow(records, intake);
	const held = records.runs.get(run);
	if (!held) throw new Error("no run");
	const [call] = Cache.ofRun({ records }, held).calls;
	expect(call?.markers.map((marker) => marker.ttl)).toEqual(["1h", "5m"]);
});

const WROTE = Buffer.from(
	ANSWER.replace(
		'"cache_read_input_tokens":900,"cache_creation_input_tokens":0',
		'"cache_read_input_tokens":0,"cache_creation_input_tokens":4000',
	),
);

const cachesOf = (records: Records) =>
	["intake", "profile_reading"].map((graphId) => {
		const [run] = records.runs.list({ graphId, limit: 1 });
		if (!run) throw new Error(`no run of ${graphId}`);
		return Cache.ofRun({ records }, run);
	});

test("a call held by the run that made it and by the one that called that run is one write, never two in parallel", () => {
	const { records } = nestedProject([
		{ request: JSON.stringify(REQUEST), body: WROTE },
	]);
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
	const sent = { request: JSON.stringify(REQUEST), body: WROTE };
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
