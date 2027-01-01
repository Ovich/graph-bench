// cost, the bench's own side: the person's budget, the gate every paid send asks first, and what is counted and kept of what
// was spent. The prices, each cost and the day's spend are read by `reading/`, which this gives with its own.
import { ChatUsage } from "@graph-bench/langgraph";
import type { Records } from "../records";
import { CostReading } from "./reading";

export { budgetBriefLine, budgetVerb } from "./budget-verb";
export { startKeepingDollars } from "./kept-dollars";
export * from "./reading";
export {
	beforePurge,
	capGate,
	carrySpend,
	countPurged,
	countUnkept,
	forgetEndedRunDollars,
	holdRunEstimate,
	keepHeldNow,
	type RunHold,
	recountSeededRuns,
	runEstimateOf,
} from "./spending-cap";

/** Answers whose model had no price when they came, priced by the table as it is now; what each one adds. */
function countOlder(context: { records: Records }): number[] {
	const { tries, labs } = context.records;
	return tries.unpriced().flatMap(({ lab, usage, ...each }) => {
		const { cost } = CostReading.ofUsage(
			context,
			CostReading.modelOf(each),
			ChatUsage.ofProvider(usage),
		);
		const held = labs.get(lab);
		if (cost === null || !held) return [];
		tries.update(each, { cost });
		labs.update(lab, { spent: held.spent + cost });
		return [cost];
	});
}

export const Cost = { ...CostReading, countOlder };
