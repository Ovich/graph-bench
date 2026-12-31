// T8: a call's and a block's long text is cut by its own form, never dropped by show's default line cap.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CallReading } from "../calls/reading";
import { SHOW_MAX_DEFAULT } from "../lib/answer-cap";
import { Records } from "../records";

test("a 24k-char context block is cut, with what is left, under the cap; the answer stays whole", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-show-cap-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const clock = () => new Date("2026-12-04T10:00:00Z");
	const records = Records.open(folder, { home, clock });
	const run = { graphId: "agent_js", name: "r5" };
	records.runs.create({
		...run,
		threadId: "t",
		runId: "run-5",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
	});
	const long = "word ".repeat(4_800);
	records.calls.add(run, {
		kind: "model",
		n: 1,
		node: "callModel",
		path: ["callModel"],
		step: 1,
		context: [{ role: "user", parts: [{ type: "text", text: long }] }],
		response: { role: "assistant", parts: [{ type: "text", text: long }] },
		state: "ended",
		source: "live",
	});
	const context = { records };
	const held = records.runs.get(run);
	if (!held) throw new Error("no run");
	// trace#1264: the request's blocks are cut under the cap, the answer is whole
	for (const part of ["0001", "0001:messages[0].content[0]"]) {
		const answer = CallReading.show(context, held, part, {
			max: SHOW_MAX_DEFAULT,
		});
		expect(answer.text).toContain("chars left");
		expect(answer.truncated).toBe(true);
	}
	const call = CallReading.show(context, held, "0001", {
		max: SHOW_MAX_DEFAULT,
	});
	expect(call.text.match(/cut: \d+ chars left/g)).toHaveLength(1);
	expect(call.text).toContain(long.trim());
	const answer = CallReading.show(context, held, "0001:response.content[0]", {
		max: SHOW_MAX_DEFAULT,
	});
	expect(answer.truncated).toBe(false);
	records.close();
});
