// What the labs screen says of a lab's money (call-labs#D19, D35 (8)).
import type { LabSummary } from "@graph-bench/contracts";
import { dollarsOf } from "../lib/amount-words";

export function budgetWordsOf(lab: LabSummary): string {
	// A failed call's lab has no baseline, so no free tries: every send needs a budget (call-labs#D14, #D19).
	if (lab.budget === undefined && lab.error)
		return lab.spent > 0
			? `spent ${dollarsOf(lab.spent)} · budget: none given (needed: this call failed, no free tries)`
			: "budget: none given (needed: this call failed, no free tries)";
	// A lab written new never sends its empty baseline, so it has no free tries either (D19, D38).
	if (lab.budget === undefined && lab.source.from === "new")
		return lab.spent > 0
			? `spent ${dollarsOf(lab.spent)} · budget: none given (needed: a lab written new has no baseline, no free tries)`
			: "budget: none given (needed: a lab written new has no baseline, no free tries)";
	if (lab.budget === undefined)
		return lab.spent > 0
			? `spent ${dollarsOf(lab.spent)} · budget: none given (3 free tries of the baseline)`
			: "budget: none given (3 free tries of the baseline)";
	const reached = lab.spent >= lab.budget ? " · budget reached" : "";
	return `spent ${dollarsOf(lab.spent)} of ${dollarsOf(lab.budget)}${reached}`;
}

/** The share of the budget spent, 0 to 1; none without a budget. */
export const budgetShareOf = (lab: LabSummary): number | undefined =>
	lab.budget ? Math.min(1, lab.spent / lab.budget) : undefined;
