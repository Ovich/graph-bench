import { expect, test } from "bun:test";
import type { CallRow, RunDetail } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { SummaryStrip } from "../runs";
import { CallsTool } from "./calls-tool";
import { captureOffWordsOf } from "./capture-off-words";
import { stopCountsWordsOf, stopFlagWordsOf } from "./stop-words";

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

const callsOf = (run: RunDetail, rows: CallRow[], capture?: "off") =>
	renderToStaticMarkup(
		<CallsTool run={run} rows={rows} capture={capture} onOpen={() => {}} />,
	);

test("the Calls bar counts stop reasons per node as the served run says, abnormal ones flagged", () => {
	const run = runOf({ stops: STOPS, stopsAbnormal: ["refusal"] });
	expect(stopCountsWordsOf(run)).toBe(
		"research 2 end_turn, 1 tool_use · strategy 1 end_turn, ⚠ 1 refusal",
	);
	const html = callsOf(run, [modelRow(1)]);
	expect(html).toContain('data-component="call-stops"');
	expect(html).toContain("⚠ 1 refusal");
});

test("a row flags an abnormal stop from the served flag, shows a normal one plainly and a missing one as a dash", () => {
	const html = callsOf(runOf(), [
		modelRow(1, { stopReason: "refusal", stopAbnormal: true }),
		modelRow(2, { stopReason: "end_turn", stopAbnormal: false }),
		modelRow(3, { stopReason: null }),
	]);
	expect(html).toContain("⚠ refusal");
	expect(html).toContain(">end_turn<");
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
		<SummaryStrip run={runOf({ stops: STOPS, stopsAbnormal: ["refusal"] })} />,
	);
	expect(flagged).toContain("stop");
	expect(flagged).toContain("⚠ 1 refusal");
	expect(
		renderToStaticMarkup(
			<SummaryStrip run={runOf({ stops: STOPS, stopsAbnormal: [] })} />,
		),
	).not.toContain("run-stop-flag");
});

test("the capture notice counts from the run's calls, and names the way to capture only when the server's capture is off", () => {
	const counts = { exact: 1, stream: 2, state: 1 };
	expect(captureOffWordsOf(counts, "active")).toBe(
		"capture: exact 1/4 · 2 from stream: format, tools, params not recorded · 1 rebuilt from state: no request.",
	);
	expect(captureOffWordsOf(counts, "off")).toContain(
		"ask your agent to turn it on",
	);
	expect(
		captureOffWordsOf({ exact: 3, stream: 0, state: 0 }, "off"),
	).toBeUndefined();
	expect(captureOffWordsOf(undefined, "off")).toBeUndefined();
});

test("the notice shows above the trace and the run header says calls: exact K/M, only when not every call is exact", () => {
	const mixed = runOf({ captureCounts: { exact: 1, stream: 1, state: 0 } });
	const html = callsOf(
		mixed,
		[modelRow(1), modelRow(2, { capture: "stream" })],
		"off",
	);
	expect(html).toContain('data-component="capture-off"');
	expect(html).toContain("Capture is off on this server");
	expect(renderToStaticMarkup(<SummaryStrip run={mixed} />)).toContain(
		"exact 1/2",
	);
	const allExact = runOf({ captureCounts: { exact: 2, stream: 0, state: 0 } });
	expect(callsOf(allExact, [modelRow(1)])).not.toContain("capture-off");
	expect(renderToStaticMarkup(<SummaryStrip run={allExact} />)).not.toContain(
		"exact 2/2",
	);
});
