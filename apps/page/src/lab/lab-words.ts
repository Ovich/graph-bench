// What the labs screen says of a lab's money (call-labs#D19, D35 (8)).
import type { LabSummary } from "@graph-bench/contracts";
import { dollarsOf } from "../lib/amount-words";

export function budgetWordsOf(lab: LabSummary): string {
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
