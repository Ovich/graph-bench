// field-019: a run's show says its stop reasons, how exact its calls are, and where a cut read's whole value is.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CallReading } from "../calls/reading";
import { Records } from "../records";
import { showVerb } from "./index";

function runWith(values: unknown, checkpointSteps: number[] = []) {
	const home = mkdtempSync(join(tmpdir(), "gbench-show-stops-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, {
		home,
		clock: () => new Date("2026-12-10T10:00:00Z"),
	});
	const run = { graphId: "agent_js", name: "r1" };
	records.runs.create({
		...run,
		threadId: "t",
		runId: "run-1",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
	});
	records.runs.update(run, { values, status: "success" } as never);
	records.calls.add(run, {
		kind: "model",
		n: 1,
		node: "strategy",
		path: ["strategy"],
		step: 1,
		context: [{ role: "user", parts: [{ type: "text", text: "hi" }] }],
		response: {
			role: "assistant",
			parts: [{ type: "text", text: "no" }],
			stopReason: "refusal",
		},
		state: "ended",
		source: "live",
	});
	for (const step of checkpointSteps)
		records.checkpoints.add(run, {
			namespace: "",
			step,
			checkpointId: `c${step}`,
			createdAt: "2026-12-10T10:00:00Z",
		});
	const context = {
		folder,
		clock: () => new Date(),
		authHeader: undefined,
		records,
	};
	const show = (flags: Record<string, string | boolean>) =>
		showVerb(context, { verb: "show", args: ["agent_js/r1"], flags, folder });
	return { records, run, show };
}

test("the run's show prints its stop line, its capture words and the stop in the row; --json carries the counts", async () => {
	const { show } = runWith({});
	const answer = await show({});
	expect(answer.text).toContain("stop: strategy ⚠ 1 refusal");
	expect(answer.text).toContain(
		"capture: exact 0/1 · 1 from stream: format, tools, params not recorded",
	);
	expect(answer.text).toContain("⚠ refusal");
	expect(answer.data).toMatchObject({
		stops: { strategy: { refusal: 1 } },
		stopsAbnormal: ["refusal"],
		captureCounts: { exact: 0, stream: 1, state: 0 },
	});
});

test("`capture on` is offered only when the server's capture is off now", () => {
	const { records, run } = runWith({});
	const held = records.runs.get(run);
	if (!held) throw new Error("no run");
	const off = CallReading.runPart({ records }, held, undefined, true);
	const active = CallReading.runPart({ records }, held, undefined, false);
	expect(off.next).toContain("gbench capture on");
	expect(active.next).not.toContain("gbench capture on");
});

test("a cut --read names the whole value's read; with no checkpoint it names --max", async () => {
	const long = "x".repeat(500);
	const withoutCheckpoint = runWith({ draft: long });
	const answer = await withoutCheckpoint.show({ read: "draft" });
	expect(answer.text).toContain("… (502 chars)");
	expect(answer.next).toContain(
		"gbench show agent_js/r1 --read draft --max 126",
	);
	const short = await runWith({ draft: "ok" }).show({ read: "draft" });
	expect(short.text).toContain('draft: "ok"');
	expect(short.next.join()).not.toContain("--max");
});

test("a cut --read with checkpoints names the state at the last root step", async () => {
	const answer = await runWith({ draft: "y".repeat(500) }, [1, 3, 2]).show({
		read: "draft",
	});
	expect(answer.next).toContain(
		"gbench show 'agent_js/r1/state@3:draft' --full --json",
	);
});
