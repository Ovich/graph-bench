// v1-F1: show reads an ended outside run's calls from its state when the watcher has not yet, so it never prices
// that run as one that made no call (D34 (3)); a bench run, a busy thread or calls already read are left alone.
import { expect, test } from "bun:test";
import { outsideCallsUnread } from "./run-show";

test("an outside run whose thread is idle and whose calls are not read yet is read at once; no other", () => {
	const outside = { byBench: false };
	expect(outsideCallsUnread(outside, "idle", [])).toBe(true);
	expect(outsideCallsUnread(outside, "busy", [])).toBe(false);
	expect(outsideCallsUnread(outside, "idle", [{ kind: "model" }])).toBe(false);
	expect(outsideCallsUnread({ byBench: true }, "idle", [])).toBe(false);
});
