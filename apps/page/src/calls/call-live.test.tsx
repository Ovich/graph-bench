// A call being answered is live: the one live pulse beside its "answering…", its bar still (0.3.0, two motions only).
import { expect, test } from "bun:test";
import type { CallRow } from "@graph-bench/contracts";
import { callRow, rangeRun } from "../runs/range.fixture";
import { callsDrawn } from "./calls-tool.fixture";

/** The call's own row: its run, which has ended, is no pulse of its own. */
const rowOf = (state: CallRow["state"]) =>
	callsDrawn([rangeRun(1)], (run) => [callRow(run, 1, { state })]).split(
		'data-testid="call-row"',
	)[1];

test("a call being answered carries the live pulse; an ended one none", () => {
	expect(rowOf("answering")).toContain('class="pulse live"');
	expect(rowOf("ended")).not.toContain('class="pulse');
});
