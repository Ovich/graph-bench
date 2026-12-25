// What a tool says of a run with no model call (V3-11): "yet" only while the run can still make one.
import { expect, test } from "bun:test";
import { noCallWordsOf } from ".";

test("V3-11: an ended run with no model call says none, never `yet`; a running one waits for one", () => {
	expect(noCallWordsOf({ callsFrom: "stream", status: "error" })).toBe(
		"no model call in this run",
	);
	expect(noCallWordsOf({ callsFrom: "stream", status: "success" })).toBe(
		"no model call in this run",
	);
	expect(noCallWordsOf({ callsFrom: "stream", status: "running" })).toBe(
		"no model call in this run yet",
	);
	expect(noCallWordsOf({ callsFrom: "stream", status: "pending" })).toBe(
		"no model call in this run yet",
	);
	expect(noCallWordsOf({ callsFrom: "state", status: "success" })).toBe(
		"no model call kept in its state",
	);
});
