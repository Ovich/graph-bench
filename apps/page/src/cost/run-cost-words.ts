// A run's cost in words (cost-cache#D34): no call is `$0.00`; calls but none priced is "— (no call priced)", or
// "— (failed)" when every call failed (V4-4: a refused call has no price to miss).
import { dollarsOf, MISSING } from "../lib/amount-words";

export function runCostWordsOf(
	cost: number | null | undefined,
	calls: number,
	failedCalls = 0,
): string {
	if (calls === 0) return dollarsOf(0);
	if (cost === null || cost === undefined)
		return `${MISSING} (${failedCalls === calls ? "failed" : "no call priced"})`;
	return dollarsOf(cost);
}
