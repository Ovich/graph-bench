// field-019#D2, #D3, #D13: stop reasons counted per node, the normal/abnormal split, the run's capture words.
import { expect, test } from "bun:test";
import type { CallRow } from "@graph-bench/contracts";
import { captureCountsOf, captureLine } from "./capture-counts";
import {
	isAbnormalStop,
	stopsAbnormalOf,
	stopsLine,
	stopsOf,
} from "./stop-reasons";

const call = (
	node: string,
	stopReason: string | null,
	capture: CallRow["capture"] = "exact",
): CallRow =>
	({ kind: "model", node, stopReason, capture }) as unknown as CallRow;

const WORKED_EXAMPLE = [
	call("research", "end_turn"),
	call("research", "tool_use"),
	call("research", "end_turn"),
	call("strategy", "end_turn"),
	call("strategy", "refusal"),
];

test("D2's worked example: the stop line and the stops counted per node", () => {
	const stops = stopsOf(WORKED_EXAMPLE);
	expect(stopsLine(stops)).toBe(
		"stop: research 2 end_turn, 1 tool_use · strategy 1 end_turn, ⚠ 1 refusal",
	);
	expect(stops).toEqual({
		research: { end_turn: 2, tool_use: 1 },
		strategy: { end_turn: 1, refusal: 1 },
	});
	expect(stopsAbnormalOf(stops)).toEqual(["refusal"]);
});

test("a call with no reply counts as a dash; a run with no model call has no line", () => {
	expect(stopsLine(stopsOf([call("a", null)]))).toBe("stop: a 1 —");
	expect(stopsLine(stopsOf([]))).toBeUndefined();
});

test("normal ends are plain; the four named ends and any unknown word are abnormal (D13)", () => {
	for (const reason of ["end_turn", "tool_use", "stop_sequence", null])
		expect(isAbnormalStop(reason)).toBe(false);
	for (const reason of [
		"refusal",
		"max_tokens",
		"model_context_window_exceeded",
		"pause_turn",
		"something_new",
	])
		expect(isAbnormalStop(reason)).toBe(true);
});

test("capture words for all-exact, stream, state and mixed runs (D3)", () => {
	const line = (kinds: CallRow["capture"][]) =>
		captureLine(
			captureCountsOf(kinds.map((kind) => call("n", "end_turn", kind))),
		);
	expect(line(["exact", "exact"])).toBe("capture: exact 2/2");
	expect(line(["stream", "stream"])).toBe(
		"capture: exact 0/2 · 2 from stream: format, tools, params not recorded",
	);
	expect(line(["state"])).toBe(
		"capture: exact 0/1 · 1 rebuilt from state: no request",
	);
	expect(line(["exact", "stream", "state"])).toBe(
		"capture: exact 1/3 · 1 from stream: format, tools, params not recorded · 1 rebuilt from state: no request",
	);
	expect(line([])).toBeUndefined();
});

test("nodes come in order of their first call's send time, not their rows' order (field-019#D2)", () => {
	const at = (node: string, n: number, sentAt: string): CallRow =>
		({ kind: "model", node, n, sentAt, stopReason: "end_turn" }) as CallRow;
	const rows = [
		at("later", 2, "2026-12-10T10:00:02Z"),
		at("grow", 1, "2026-12-10T10:00:01Z"),
		at("later", 3, "2026-12-10T10:00:03Z"),
	];
	expect(stopsLine(stopsOf(rows))).toBe(
		"stop: grow 1 end_turn · later 2 end_turn",
	);
});
