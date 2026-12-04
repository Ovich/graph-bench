// A lab's budget (call-labs#D19, D35 (1)): the baseline's 3 free tries, then a budget the agent gives, refused once
// spent reaches it.
import { expect, test } from "bun:test";
import { REQUIRED_FILLS, REQUIRED_KEYS } from "./consts";
import { budgetWhy } from "./lab-sending";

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
