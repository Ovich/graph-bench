// A call being answered is live: the one live pulse beside its "answering…", its bar still (0.3.0, two motions only).
import { expect, test } from "bun:test";
import type { CallRow, RunDetail } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { CallsTool } from "./calls-tool";

const run = {
	graphId: "agent",
	name: "r1",
	threadId: "t-1",
	status: "running",
	startedBy: "graph-bench",
	byBench: true,
	startedAt: "2026-12-10T10:00:00.000Z",
	calls: 1,
	callsFrom: "stream",
} as RunDetail;

const rowOf = (state: CallRow["state"]): CallRow => ({
	seq: 1,
	kind: "model",
	n: 1,
	number: "0001",
	node: "think",
	path: ["think"],
	step: 3,
	model: "claude-sonnet-5-5",
	state,
	tags: [],
	source: "live",
	capture: "exact",
});

const shown = (state: CallRow["state"]) =>
	renderToStaticMarkup(
		<CallsTool run={run} rows={[rowOf(state)]} onOpen={() => {}} />,
	);

test("a call being answered carries the live pulse; an ended one none", () => {
	expect(shown("answering")).toContain('class="pulse live"');
	expect(shown("ended")).not.toContain('class="pulse');
});
