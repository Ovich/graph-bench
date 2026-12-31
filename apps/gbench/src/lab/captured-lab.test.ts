// A lab from a captured call starts from the bytes the hook caught (capture-hook#D9, US6); a lab from a call it did not
// see says it is approximate. Fixtures are capture files in the hook's format.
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
import { LAB_FROM_STREAM, MISSING_IN_REQUEST } from "./reading/consts";
import { foundCall, rebuiltOf } from "./reading/found-call";
import { bodyChangesOf } from "./reading/lab-files";
import { splicedBody } from "./reading/request-body";

// As an SDK that pretty-prints and orders keys its own way would send it: whitespace the lab must keep as it is.
const SENT = `{
  "max_tokens": 64,
  "messages": [ { "role": "user", "content": "How many words: the quick fox?" },
    {"role":"assistant","content":[{"type":"tool_use","id":"t1","name":"count","input":{"text":"x"}}]},
    {"role":"user","content":[{"type":"tool_result","tool_use_id":"t1","content":"3"}]} ],
  "model": "claude-haiku-5-5",
  "system": [ {"type":"text","text":"You count words.","cache_control":{"type":"ephemeral"}} ],
  "tools": [{"name":"count","description":"counts \\"words\\"","input_schema":{"type":"object"}}]
}`;

function runWithCapturedThinkAndPlainAct() {
	const folder = folderWith();
	const run = runWithModelCalls(folder.records, ["think"]);
	folder.records.calls.add(run, {
		kind: "model",
		n: 2,
		node: "act",
		path: ["act"],
		step: 2,
		context: [{ role: "user", parts: [{ type: "text", text: "hi" }] }],
		state: "ended",
		source: "live",
	});
	writeFileSync(
		folder.file(5),
		`${callLines(5, 1, NOW - 900, tagsOf("think"), { request: SENT }).join("\n")}\n`,
	);
	Calls.captured.readNow(folder.records, folder.intake);
	return { ...folder, run };
}

const addressOf = (n: number) => ({ graphId: "agent", run: "r1", n });

test("the lab's recorded body is the captured request, byte for byte, its blocks found where they are", () => {
	const { records } = runWithCapturedThinkAndPlainAct();
	const found = foundCall({ records }, addressOf(1));
	if (typeof found === "string") throw new Error(found);
	const rebuilt = rebuiltOf(found);
	expect(rebuilt?.exact).toBe(true);
	expect(rebuilt?.note).toBeUndefined();
	expect(rebuilt?.written.body.toString("utf8")).toBe(SENT);
	expect(Object.keys(rebuilt?.written.files ?? {})).toEqual(
		expect.arrayContaining([
			"system[0].system.md",
			"messages[0].content[0].user.md",
			"messages[1].content[0].tool_use.json",
			"messages[2].content[0].tool_result.json",
			"tools.json",
		]),
	);
	expect(rebuilt?.written.files["system[0].system.md"]).toBe(
		"You count words.",
	);
	expect(
		JSON.parse(rebuilt?.written.files["tools.json"] ?? "")[0].description,
	).toBe('counts "words"');
	// a part the request did not set is marked as such, not as missing from the stream
	expect(
		JSON.parse(rebuilt?.written.files["params.json"] ?? "").tool_choice,
	).toBe(MISSING_IN_REQUEST);
});

test("an edit changes only its block's bytes; every other byte of the request stays", () => {
	const { records } = runWithCapturedThinkAndPlainAct();
	const found = foundCall({ records }, addressOf(1));
	if (typeof found === "string") throw new Error(found);
	const parent = rebuiltOf(found)?.written;
	if (!parent) throw new Error("no body");
	const edited = {
		...parent.files,
		"system[0].system.md": "You count syllables.",
	};
	const sent = splicedBody(parent, bodyChangesOf(parent, edited)).body.toString(
		"utf8",
	);
	expect(sent).toBe(SENT.replace("You count words.", "You count syllables."));
});

test("a lab from a call the hook did not see says what it lacks, by the call's kind", () => {
	const { records } = runWithCapturedThinkAndPlainAct();
	const found = foundCall({ records }, addressOf(2));
	if (typeof found === "string") throw new Error(found);
	const rebuilt = rebuiltOf(found);
	expect(rebuilt?.exact).toBeUndefined();
	expect(rebuilt?.note).toContain(LAB_FROM_STREAM);
	expect(rebuilt?.capture).toBe("stream");
	expect(LAB_FROM_STREAM).toBe(
		"assembled from the stream: format, tools, params not recorded (marked missing in their files)",
	);
});
