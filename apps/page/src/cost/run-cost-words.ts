// A run's cost in words (cost-cache#D34): no call is `$0.00`; calls but none priced is "— (no call priced)".
import { dollarsOf, MISSING } from "../lib/amount-words";

export function runCostWordsOf(
	cost: number | null | undefined,
	calls: number,
): string {
	if (calls === 0) return dollarsOf(0);
	if (cost === null || cost === undefined) return `${MISSING} (no call priced)`;
	return dollarsOf(cost);
}
