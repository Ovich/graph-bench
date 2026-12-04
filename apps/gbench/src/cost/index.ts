// cost (cost-cache plan §3 cost): the price table and each call's, node's and run's cost, computed when read from
// the records and the table (D19). Imports neither cache/ nor runs/, discovery/, instance/.
import type { CallCost, RunCost, VerbAnswer } from "@graph-bench/contracts";
import type { CallRecord, RunRow } from "../records";
import { callCostOf, runCostOf, writeCostOf } from "./call-pricing";
import { type CostContext, costLensOf } from "./cost-lens";
import { type PriceTable, priceTableOf } from "./price-table";

export { usageOfCall } from "./call-pricing";
export { type CostContext, costText } from "./cost-lens";
export type { PriceTable } from "./price-table";

/** The shipped table with the project's rows over it; doctor hands only the folder. */
function table(context: {
	records: { project: { folder: string } };
}): PriceTable {
	return priceTableOf(context.records.project.folder);
}

function ofCall(context: CostContext, call: CallRecord): CallCost {
	return callCostOf(table(context), call);
}

function ofRun(context: CostContext, run: RunRow): RunCost {
	return runCostOf(table(context), context.records.calls.of(run));
}

/** `--cost`. */
function show(context: CostContext, run: RunRow): VerbAnswer {
	const calls = context.records.calls.of(run);
	const read = table(context);
	return costLensOf(context, run, runCostOf(read, calls), calls, (call) =>
		callCostOf(read, call),
	);
}

/** Pricing many calls against one reading of the table (cache/ prices a run's calls and its double writes). */
function pricer(context: CostContext) {
	const read = table(context);
	return {
		ofCall: (call: CallRecord): CallCost => callCostOf(read, call),
		/** Its cache write alone, priced as written. */
		ofWrite: (call: CallRecord): number | null => writeCostOf(read, call),
		/** The model's least cacheable prompt, when the table states it. */
		minimumOf: (call: CallRecord): number | null =>
			read.rowOf(call.model)?.cache_min_tokens ?? null,
	};
}

export const Cost = { ofCall, ofRun, table, show, pricer };
