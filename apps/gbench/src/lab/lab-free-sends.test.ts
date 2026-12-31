// Which sends are free (experiments#D12): the baseline unchanged within its 3 tries; everything else is counted and
// refused while experiments are rebuilt (node-replay#D8).
import { expect, test } from "bun:test";
import type { LabRecord } from "../records";
import type { LabContext } from "./lab-context";
import { matchOf } from "./lab-sending";
import type { RoundOutcome } from "./lab-tries";
import { REQUIRED_FILLS, REQUIRED_KEYS } from "./reading/consts";
import { isFreeSend } from "./reading/planned-variant";

test("the baseline unchanged is free for 3 tries, the planned --n included; a fourth is counted", () => {
	expect(isFreeSend({ free: true }, 3, 0)).toBe(true);
	expect(isFreeSend({ free: true }, 1, 3)).toBe(false);
	expect(isFreeSend({ free: true }, 2, 2)).toBe(false);
});

test("a changed variant, or a lab written new, is never free", () => {
	expect(isFreeSend({ free: false }, 1, 0)).toBe(false);
});

test("every required key has a fill, so a missing-key refusal's next: always sends (D37)", () => {
	for (const key of REQUIRED_KEYS) expect(REQUIRED_FILLS[key]).toBeDefined();
});

test("a hand-written lab whose first send failed still reads nothing to compare (D16, V4-5)", () => {
	const lab = { source: { from: "new" } } as unknown as LabRecord;
	const failed = {
		round: 1,
		stoppedAfterFirst: false,
		tries: [{ n: 1, answer: { status: 0 } }],
	} as unknown as RoundOutcome;
	expect(matchOf({} as LabContext, lab, failed)).toEqual({
		verdict: "nothing to compare",
		why: "a lab written by hand",
	});
});
