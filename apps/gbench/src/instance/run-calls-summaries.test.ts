// A settled run's calls summary is kept until its row, its calls, its captured calls or the price file move (field-019#D19).
import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { folderWith } from "../calls/capture-fixture-files";
import { runCallsSummaryOf } from "./run-calls-summaries";

const RUN = { graphId: "agent", name: "r1" };

function settledRun() {
	const { records, folder } = folderWith();
	records.runs.create({
		...RUN,
		threadId: "t1",
		runId: "run-1",
		startedBy: "bench",
		byBench: true,
		worktree: "",
		commit: "",
		status: "success",
		endedAt: "2026-12-10T10:00:00Z",
	});
	const run = () => {
		const held = records.runs.get(RUN);
		if (!held) throw new Error("no run");
		return held;
	};
	const addCall = (n: number, state: "answering" | "ended" = "ended") =>
		records.calls.add(RUN, {
			kind: "model",
			n,
			lcRunId: `lc-${n}`,
			node: "think",
			path: ["think"],
			step: n,
			model: "claude-sonnet-5-5",
			usage: { input_tokens: 1000, output_tokens: 100 },
			state,
			source: "live",
		});
	return { records, folder, run, addCall };
}

test("a settled run's summary is the same answer while nothing moved, and read again when a call is added", () => {
	const { records, run, addCall } = settledRun();
	addCall(1);
	const first = runCallsSummaryOf(records, run());
	expect(runCallsSummaryOf(records, run())).toBe(first);
	addCall(2);
	const second = runCallsSummaryOf(records, run());
	expect(second).not.toBe(first);
	expect([first.calls, second.calls]).toEqual([1, 2]);
});

test("a call completed in place, a run's end and a price file edit each read the summary again", () => {
	const { records, folder, run, addCall } = settledRun();
	const seq = addCall(1, "answering");
	const before = runCallsSummaryOf(records, run());
	records.calls.update(RUN, seq, { state: "ended" });
	const completed = runCallsSummaryOf(records, run());
	expect(completed).not.toBe(before);

	records.runs.update(RUN, { endedAt: "2026-12-10T10:05:00Z" });
	const ended = runCallsSummaryOf(records, run());
	expect(ended).not.toBe(completed);

	mkdirSync(join(folder, ".graph-bench"), { recursive: true });
	writeFileSync(
		join(folder, ".graph-bench", "prices.json"),
		JSON.stringify({
			models: {
				"claude-sonnet-5-5": {
					input: 1,
					output: 1,
					cache_read: 1,
					write_5m: 1,
					write_1h: 1,
				},
			},
		}),
	);
	expect(runCallsSummaryOf(records, run())).not.toBe(ended);
});
