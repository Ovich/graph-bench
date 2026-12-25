// G-5: a run's calls are counted once, whatever shows them: from the rows once they are read, from the run's own read until
// then; the Calls view says no count while it reads.
import { expect, test } from "bun:test";
import type { CallRow, RunDetail } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { CallsTool } from "../calls";
import { callsDrawn, STANDS } from "../calls/calls-tool.fixture";
import { rangeRun } from "./range.fixture";
import { runCountedFromRows } from "./run-calls-count";

const run = {
	graphId: "intake",
	name: "r246",
	threadId: "t-1",
	status: "running",
	startedBy: "app",
	byBench: false,
	startedAt: "2026-12-23T10:00:00.000Z",
	calls: 3,
	callsFrom: "stream",
} as RunDetail;

const modelRow = (n: number): CallRow => ({
	seq: n,
	kind: "model",
	n,
	number: `000${n}`,
	node: "read",
	path: ["read"],
	step: 1,
	model: "claude-sonnet-5-5",
	state: "ended",
	tags: [],
	source: "live",
	capture: "exact",
});
const fourModelCallsAndATool: CallRow[] = [
	modelRow(1),
	modelRow(2),
	{ ...modelRow(3), kind: "tool", n: undefined, number: null },
	modelRow(4),
	modelRow(5),
];

test("rows read: the run's calls are the rows' model calls, whatever the run's own read said", () => {
	expect(runCountedFromRows(run, fourModelCallsAndATool, true)?.calls).toBe(4);
});

test("rows not read yet: the run's own read stands", () => {
	expect(runCountedFromRows(run, [], false)?.calls).toBe(3);
	expect(runCountedFromRows(undefined, [], false)).toBeUndefined();
});

test("the Calls view's count is its rows' model calls; while they are read it says so, never 0", () => {
	const reading = renderToStaticMarkup(
		<CallsTool place={STANDS} range={{}} liveSeq={0} onOpen={() => {}} />,
	);
	expect(reading).toContain('data-testid="range-reading"');
	expect(reading).not.toContain(">0<");
	const read = callsDrawn(
		[rangeRun(1, { calls: 4 })],
		() => fourModelCallsAndATool,
	);
	expect(read).toContain("model calls");
	expect(read).toContain(">4<");
	expect(read).toContain(">4 calls<");
});
