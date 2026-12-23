// L-6: a call the run's nested run made names that run, in its row and, opened, with the way to it.
import { expect, test } from "bun:test";
import type { CallRow, RunDetail } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { CallsTool } from "./calls-tool";

const run = {
	graphId: "application",
	name: "r249",
	threadId: "thread-0123456789",
	status: "success",
	startedBy: "app",
	byBench: false,
	startedAt: "2026-12-10T10:00:00.000Z",
	calls: 2,
	callsFrom: "stream",
} as RunDetail;

const row = (n: number, nestedRun?: string): CallRow => ({
	seq: n,
	kind: "model",
	n,
	number: `000${n}`,
	node: nestedRun ? "gatherer › answer_placed" : "agent",
	path: [nestedRun ? "gatherer › answer_placed" : "agent"],
	step: 1,
	state: "ended",
	tags: [],
	source: "live",
	capture: "exact",
	...(nestedRun ? { nestedRun } : {}),
});

const htmlOf = (openedNumber?: string) =>
	renderToStaticMarkup(
		<CallsTool
			run={run}
			rows={[row(1), row(2, "profile_reading/r179")]}
			openedNumber={openedNumber}
			onOpen={() => {}}
			onOpenRun={() => {}}
		/>,
	);

test("L-6: the row of a call the nested run made says the run; the run's own call says none", () => {
	const html = htmlOf();
	expect(html.match(/>in profile_reading\/r179</g)?.length).toBe(1);
});

test("L-6: the opened call the nested run made leads to that run", () => {
	expect(htmlOf("0002")).toContain('data-testid="call-nested-run"');
	expect(htmlOf("0001")).not.toContain('data-testid="call-nested-run"');
});
