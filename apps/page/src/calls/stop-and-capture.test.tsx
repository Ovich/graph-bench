import { expect, test } from "bun:test";
import type { CallRow, RunDetail } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { rangeRun } from "../runs/range.fixture";
import { SummaryStrip } from "../shell/summary-strip";
import { callsDrawn } from "./calls-tool.fixture";
import { captureOffWordsOf } from "./capture-off-words";
import { stopFlagWordsOf } from "./stop-words";

const STRIP = { failedCalls: [] as CallRow[], onOpenCall: () => {} };

const STOPS = {
	research: { end_turn: 2, tool_use: 1 },
	strategy: { end_turn: 1, refusal: 1 },
};

const runOf = (extra: Partial<RunDetail> = {}): RunDetail =>
	({
		graphId: "review_js",
		name: "review",
		threadId: "thread-0123456789",
		status: "success",
		startedBy: "graph-bench",
		byBench: true,
		startedAt: "2026-12-10T10:00:00.000Z",
		endedAt: "2026-12-10T10:00:02.000Z",
		calls: 5,
		callsFrom: "stream",
		...extra,
	}) as RunDetail;

const modelRow = (seq: number, extra: Partial<CallRow> = {}): CallRow => ({
	seq,
	kind: "model",
	n: seq,
	number: String(seq).padStart(4, "0"),
	node: "strategy",
	path: ["strategy"],
	step: seq,
	model: "claude-sonnet-4",
	state: "ended",
	tags: [],
	source: "live",
	capture: "exact",
	...extra,
});

const callsOf = (rows: CallRow[], capture?: "off") =>
	callsDrawn([rangeRun(1, { calls: rows.length })], () => rows, {
		captureOf: () => capture,
	});

test("a row flags an abnormal stop from the served flag, leaves a normal one and a missing one unsaid", () => {
	const html = callsOf([
		modelRow(1, { stopReason: "refusal", stopAbnormal: true }),
		modelRow(2, { stopReason: "end_turn", stopAbnormal: false }),
		modelRow(3, { stopReason: null }),
	]);
	expect(html).toContain("⚠ refusal");
	expect(html).not.toContain("⚠ end_turn");
});

test("the run header flags a stop only when a call ended abnormally, naming the first reason and the others", () => {
	expect(
		stopFlagWordsOf(runOf({ stops: STOPS, stopsAbnormal: ["refusal"] })),
	).toBe("⚠ 1 refusal");
	expect(
		stopFlagWordsOf(
			runOf({
				stops: { a: { max_tokens: 2, refusal: 1 } },
				stopsAbnormal: ["max_tokens", "refusal"],
			}),
		),
	).toBe("⚠ 3 max_tokens +1 more");
	expect(
		stopFlagWordsOf(runOf({ stops: STOPS, stopsAbnormal: [] })),
	).toBeUndefined();
	const flagged = renderToStaticMarkup(
		<SummaryStrip
			{...STRIP}
			run={runOf({ stops: STOPS, stopsAbnormal: ["refusal"] })}
		/>,
	);
	expect(flagged).toContain("stop");
	expect(flagged).toContain("⚠ 1 refusal");
	expect(
		renderToStaticMarkup(
			<SummaryStrip
				{...STRIP}
				run={runOf({ stops: STOPS, stopsAbnormal: [] })}
			/>,
		),
	).not.toContain("run-stop-flag");
});

test("the capture notice counts from the run's calls, and says capture off only when the server's capture is off", () => {
	const counts = { exact: 1, stream: 2, state: 1 };
	expect(captureOffWordsOf(counts, "active")).toBe(
		"capture: exact 1/4 · 2 from stream: format, tools, params not recorded · 1 rebuilt from state: no request",
	);
	expect(captureOffWordsOf(counts, "off")).toContain("· capture off");
	expect(
		captureOffWordsOf({ exact: 3, stream: 0, state: 0 }, "off"),
	).toBeUndefined();
	expect(captureOffWordsOf(undefined, "off")).toBeUndefined();
});

test("a run's line over its calls and its opened pane say calls: exact K/M, what the others lack on hover, only when not every call is exact", () => {
	const mixed = runOf({ captureCounts: { exact: 1, stream: 1, state: 0 } });
	const html = callsOf(
		[modelRow(1), modelRow(2, { capture: "stream" })],
		"off",
	);
	expect(html).toMatch(
		/title="capture: exact 1\/2 · 1 from stream[^"]*· capture off"[^>]*>exact 1\/2</,
	);
	expect(
		renderToStaticMarkup(<SummaryStrip {...STRIP} run={mixed} />),
	).toContain("exact 1/2");
	const allExact = runOf({ captureCounts: { exact: 2, stream: 0, state: 0 } });
	expect(callsOf([modelRow(1)])).not.toContain("exact 1/1");
	expect(
		renderToStaticMarkup(<SummaryStrip {...STRIP} run={allExact} />),
	).not.toContain("exact 2/2");
});
