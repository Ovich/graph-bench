// CostReading and cache read a captured call's own usage and real cache markers (capture-hook#D8, US5): the stream's call and its
// capture are one call, priced and marked from what the API reported and what went out.
import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { type CacheCall, causeWordsOf } from "@graph-bench/contracts";
import { Calls } from "../../calls";
import {
	callLines,
	folderWith,
	NOW,
	runWithModelCalls,
	tagsOf,
} from "../../calls/capture-fixture-files";
import { CostReading } from "../../cost/reading";
import { CacheReading } from ".";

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
	const cost = CostReading.ofRun(context, held);
	expect(cost.cost).not.toBeNull();
	expect(cost.cost).toBeGreaterThan(0);
	const [call] = CacheReading.ofRun(context, held).calls;
	expect(call).toMatchObject({
		call: "0001",
		outcome: "read",
		read: 900,
		plain: 10,
		written: 0,
	});
});

const FORMAT = { type: "json_schema", schema: { required: ["field"] } };
test.each([
	["output_config.format", { output_config: { format: FORMAT } }],
	["tools", { tools: [{ name: "look", input_schema: {} }] }],
	["tool_choice", { tool_choice: { type: "any" } }],
	["thinking", { thinking: { type: "enabled", budget_tokens: 1024 } }],
	["output_config.effort", { output_config: { effort: "low" } }],
])(
	"another %s is another cache, whatever the blocks; the request's own cache_control marks its last block",
	(changed, setting) => {
		const { records, intake, file } = folderWith();
		const run = runWithModelCalls(records, []);
		const answer = (id: number) =>
			Buffer.from(
				ANSWER.replace(
					/"cache_read_input_tokens":900,"cache_creation_input_tokens":0/,
					`"cache_read_input_tokens":0,"cache_creation_input_tokens":2000`,
				).replace('"m"', `"m${id}"`),
			);
		const request = (id: number) =>
			JSON.stringify({
				model: REQUEST.model,
				max_tokens: 64,
				cache_control: { type: "ephemeral" },
				...(id === 2 ? setting : {}),
				system: "Be brief.",
				messages: [{ role: "user", content: "the same question" }],
			});
		writeFileSync(
			file(5),
			`${[1, 2].flatMap((id) => callLines(5, id, NOW - 1_000 + id * 100, tagsOf("think", { step: id, task_id: `task-${id}` }), { request: request(id), body: answer(id) })).join("\n")}\n`,
		);
		Calls.captured.readNow(records, intake);
		const held = records.runs.get(run);
		if (!held) throw new Error("no run");
		const [first, second] = CacheReading.ofRun({ records }, held).calls;
		expect(first?.markers).toEqual([{ block: 1, ttl: "5m" }]);
		expect(second).toMatchObject({
			outcome: "written",
			cause: "an earlier block changed",
			changedBlock: changed,
			missedFrom: `${run.graphId}/${run.name}/0001`,
		});
		// all but what changed was there to read
		expect(second?.missed).toBeGreaterThan(0);
		expect(second?.missed).toBeLessThanOrEqual(2_000);
		expect(causeWordsOf(second as CacheCall)).toMatch(
			/than the earlier call: no.* could be read$/,
		);
		expect(
			causeWordsOf({ ...(second as CacheCall), read: 220, input: 2_000 }),
		).toMatch(/than the earlier call: only 11% was read$/);
	},
);

test("the cache marks are the request's real cache_control positions, with their ttl", () => {
	const { records, run, intake } = runWithCapturedThink();
	Calls.captured.readNow(records, intake);
	const held = records.runs.get(run);
	if (!held) throw new Error("no run");
	const [call] = CacheReading.ofRun({ records }, held).calls;
	expect(call?.markers.map((marker) => marker.ttl)).toEqual(["1h", "5m"]);
});
