// C3 #15: `gbench --stop` ends on what comes next, never the line that starts the bench again.
import { expect, test } from "bun:test";
import { EXIT } from "@graph-bench/contracts";
import type { StopOutcome } from ".";
import { stopAnswerOf } from "./stop-answer";

test("C3 #15: a stop, a stop of nothing, a stop held by other checkouts: no line that starts the bench again", () => {
	const outcomes: StopOutcome[] = [
		{ kind: "stopped" },
		{ kind: "none" },
		{ kind: "ended", pid: 7 },
		{ kind: "in-use", by: [{ folder: "/b", why: "an experiment runs" }] },
	];
	for (const outcome of outcomes) {
		const answer = stopAnswerOf(outcome, "instance");
		expect([outcome.kind, answer.next, answer.exit]).toEqual([
			outcome.kind,
			[],
			EXIT.done,
		]);
	}
	const notEnded = stopAnswerOf(
		{ kind: "not-ended", pid: 7, reason: "access denied" },
		"instance",
	);
	expect([notEnded.next, notEnded.exit]).toEqual([[], EXIT.failed]);
	expect(stopAnswerOf({ kind: "stopped" }, "instance").text).toBe("stopped");
	expect(stopAnswerOf({ kind: "none", serversEnded: 1 }, "instance").text).toBe(
		"no instance running; 1 version server a killed bench had left is stopped",
	);
});
