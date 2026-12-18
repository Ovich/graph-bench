// NEW-15: `lab --from-runs` says plainly when no new case was made, with what was asked and searched.
import { expect, test } from "bun:test";
import type { CaseRecord } from "../records";
import { matchedHead } from "./cases-from-runs";

const asked = "reply in 3 runs of routed_js";
const keptCase = { name: "a-r1-s2", tag: "a" } as CaseRecord;
const head = (made: number, kept: CaseRecord[], refused = 0) =>
	matchedHead({
		asked,
		made,
		kept,
		refused,
		recordings: 1,
		node: "reply",
		tag: "b",
	});

test("cases made: counted, the kept ones beside", () => {
	expect(head(2, [keptCase])).toBe(
		"2 cases (1 kept) from 1 recording · node reply · tag b",
	);
});

test("no new case: the inputs found are cases already, by name and tag, never '0 cases'", () => {
	expect(head(0, [keptCase])).toBe(
		"no new case: the one input of reply in 3 runs of routed_js is a case already: a-r1-s2 (tag a)",
	);
});

test("nothing matched: every input refused, said so with the runs searched", () => {
	expect(head(0, [], 2)).toBe(
		"nothing matched: no input of reply in 3 runs of routed_js can be a case, 2 refusals below",
	);
});
