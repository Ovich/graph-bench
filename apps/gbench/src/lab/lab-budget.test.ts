// A lab's budget (call-labs#D19, D35 (1)): the baseline's 3 free tries, then a budget the agent gives, refused once
// spent reaches it.
import { expect, test } from "bun:test";
import type { LabRecord } from "../records";
import { REQUIRED_FILLS, REQUIRED_KEYS } from "./consts";
import type { LabContext } from "./lab-context";
import { budgetWhy, matchOf, sentBodyOf } from "./lab-sending";
import type { RoundOutcome } from "./lab-tries";

const baseline = { free: true, isNew: false };
const changed = { free: false, isNew: true };

test("the baseline unchanged is free for 3 tries, a fourth needs a budget", () => {
	expect(budgetWhy({ spent: 0 }, baseline, 3, 0)).toBeUndefined();
	expect(budgetWhy({ spent: 0.0001 }, baseline, 1, 3)).toContain(
		"free tries are spent",
	);
});

test("a changed variant needs the lab's budget, refused once spent reaches it", () => {
	expect(budgetWhy({ spent: 0 }, changed, 3, 0)).toContain(
		"needs the lab's budget",
	);
	expect(
		budgetWhy({ spent: 0.0001, budget: 0.05 }, changed, 3, 0),
	).toBeUndefined();
	expect(budgetWhy({ spent: 0.000113, budget: 0.00001 }, changed, 3, 0)).toBe(
		"budget reached",
	);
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

test("a lab written new sends no empty system block; a call's lab sends its body as recorded (D38, D3)", () => {
	const body =
		'{"model":"m","max_tokens":1024,"system":[{"type":"text","text":""}],"messages":[]}';
	const lab = (from: string) => ({ source: { from } }) as unknown as LabRecord;
	expect(sentBodyOf(lab("new"), body)).toBe(
		'{"model":"m","max_tokens":1024,"messages":[]}',
	);
	expect(sentBodyOf(lab("call"), body)).toBe(body);
});
