// A command takes in what the hook has just written before it reads: a run that ended a moment ago is shown with its last
// call, whatever the bench's own tick has read (page-apart#D1).
import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import {
	callLines,
	clock,
	folderWith,
	runWithModelCalls,
	tagsOf,
} from "../calls/capture-fixture-files";
import { showVerb } from ".";

test("show of a run just ended says its last call as the hook kept it, no tick of the bench gone by", async () => {
	const { records, folder, file } = folderWith();
	runWithModelCalls(records, ["think"]);
	writeFileSync(
		file(4242),
		`${callLines(4242, 1, clock().getTime(), tagsOf("think"), {
			request: JSON.stringify({
				model: "claude-haiku-5-5",
				max_tokens: 8,
				messages: [{ role: "user", content: "Where is my parcel?" }],
			}),
		}).join("\n")}\n`,
	);
	const shown = await showVerb(
		{ folder, clock, authHeader: undefined, records },
		{
			verb: "show",
			args: ["agent/r1/0001"],
			flags: { context: true },
			folder,
		},
	);
	expect(shown.text).toContain("Where is my parcel?");
});
