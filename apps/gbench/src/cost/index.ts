// cost (cost-cache plan §3 cost): the price table and each call's, node's and run's cost, computed when read from
// the records and the table (D19). Imports neither cache/ nor runs/, discovery/, instance/.
import type { CallCost, RunCost, VerbAnswer } from "@graph-bench/contracts";
import { ChatUsage, type Usage } from "@graph-bench/langgraph";
import { CallReading } from "../calls/reading";
import type { CallRecord, RunRow } from "../records";
import { Versions } from "../versions";
import {
	cacheEffectOf,
	callCostOf,
	costOfCalls,
	longerWriteOf,
	readInsteadOf,
	runCostOf,
	usageCostOf,
	writeCostOf,
} from "./call-pricing";
import { OLD_PRICES_FILE } from "./consts";
import { type CostContext, costLensOf } from "./cost-lens";
import {
	oldPricesOf,
	type PriceTable,
	pricedModelOf,
	priceTableOf,
	projectPricesStampOf,
} from "./price-table";

export { budgetBriefLine, budgetVerb } from "./budget-verb";
export { usageOfCall } from "./call-pricing";
export {
	type CostContext,
	callCostText,
	costText,
	dollarsByKindText,
} from "./cost-lens";
export { CAP_LINE, dayBudgetOf, extendLine } from "./daily-budget";
export type { PriceTable } from "./price-table";
export { daysBeforeOf, spendLogOf } from "./spend-log";
export {
	beforePurge,
	budgetWords,
	type CapRefusal,
	capGate,
	carrySpend,
	countPurged,
	countUnkept,
	forgetEndedRunDollars,
	holdRunEstimate,
	keepHeldNow,
	limitOf,
	priceItText,
	type RunHold,
	recountSeededRuns,
	runEstimateOf,
	spendingOf,
	spentToday,
	type UnpricedModels,
	unpricedModelsOf,
} from "./spending-cap";

/** The shipped table with the project's rows over it; doctor hands only the folder. */
function table(context: {
	records: { project: { folder: string } };
}): PriceTable {
	return priceTableOf(context.records.project.folder);
}

/** The run's records as read: a captured call carries the API's own usage (capture-hook#D8). */
function callsOf(context: CostContext, run: RunRow): CallRecord[] {
	return CallReading.read(context.records, run).map((read) => read.record);
}

function ofCall(context: CostContext, call: CallRecord): CallCost {
	return callCostOf(table(context), call);
}

/** A usage priced by model, not a recorded call's (call-labs#D16: a lab's try). */
function ofUsage(
	context: CostContext,
	model: string | null,
	usage: Usage,
): CallCost {
	return usageCostOf(table(context), model, usage);
}

function ofRun(context: CostContext, run: RunRow): RunCost {
	return runCostOf(table(context), callsOf(context, run));
}

/** `--cost`. */
function show(context: CostContext, run: RunRow): VerbAnswer {
	const calls = callsOf(context, run);
	const read = table(context);
	return costLensOf(context, run, runCostOf(read, calls), calls);
}

/** Pricing many calls against one reading of the table (cache/ prices a run's calls and its double writes). */
function pricer(context: { records: { project: { folder: string } } }) {
	const read = table(context);
	return {
		ofCall: (call: CallRecord): CallCost => callCostOf(read, call),
		/** Its cache write alone, priced as written. */
		ofWrite: (call: CallRecord): number | null => writeCostOf(read, call),
		/** What reading that many of its tokens instead would have saved. */
		ofMissed: (
			call: CallRecord,
			tokens: { written: number; plain: number },
		): number | null => readInsteadOf(read, call, tokens),
		/** What writing that many of its tokens for 1 h costs over 5 min. */
		ofLongerWrite: (call: CallRecord, tokens: number): number | null =>
			longerWriteOf(read, call, tokens),
		/** What the cache saved and the write premium paid, priced as the call. */
		effectOf: (call: CallRecord) => cacheEffectOf(read, call),
		/** The model's least cacheable prompt, when the table states it. */
		minimumOf: (call: CallRecord): number | null =>
			read.rowOf(call.model)?.cache_min_tokens ?? null,
	};
}

/** doctor's line (cost-cache#D11, #D34): the shipped table's date and source, the project's rows or why ignored. */
function pricesLine(folder: string): string {
	const read = table({ records: { project: { folder } } });
	const old = oldPricesOf(folder);
	return [
		`prices: shipped ${read.read} (${read.source})`,
		...(read.project
			? [
					"ignored" in read.project
						? `the project's ignored: ${read.project.ignored}`
						: `the project's own for ${read.project.models.join(", ")}`,
				]
			: []),
		...(old.ignored ? [`${OLD_PRICES_FILE} ignored: ${old.ignored}`] : []),
		...(old.ignored || Object.keys(old.models).length
			? [
					`move what ${OLD_PRICES_FILE} holds under "prices" in ${Versions.settingsFileOf(folder)}`,
				]
			: []),
	].join("; ");
}

/** Answers whose model had no price when they came, priced by the table as it is now; what each one adds. */
function countOlder(context: CostContext): number[] {
	const { tries, labs } = context.records;
	return tries.unpriced().flatMap(({ lab, usage, ...each }) => {
		const { cost } = ofUsage(
			context,
			pricedModelOf(each),
			ChatUsage.ofProvider(usage),
		);
		const held = labs.get(lab);
		if (cost === null || !held) return [];
		tries.update(each, { cost });
		labs.update(lab, { spent: held.spent + cost });
		return [cost];
	});
}

/** What one send of a body may cost, leaning high: its bytes / 4 in, its max_tokens out (default 4096); null with no price. */
function mostOfSend(
	context: CostContext,
	model: string | null,
	body: string,
): number | null {
	const input = Math.ceil(Buffer.byteLength(body) / 4);
	const maxTokens = (JSON.parse(body) as { max_tokens?: unknown }).max_tokens;
	return ofUsage(context, model, {
		input,
		plain: input,
		read: 0,
		written: 0,
		output: typeof maxTokens === "number" ? maxTokens : 4096,
		split: "not reported",
		inferenceGeo: null,
		reported: "whole",
		outputFrom: "usage",
	}).cost;
}

export const Cost = {
	/** What priced calls came to together and by node: a run's, or a range's over several graphs. */
	ofCalls: costOfCalls,
	countOlder,
	ofCall,
	ofUsage,
	mostOfSend,
	ofRun,
	table,
	show,
	pricer,
	pricesLine,
	modelOf: pricedModelOf,
	/** A model's price as it is now, for what is sent now: a file that changes or breaks later changes nothing of it. */
	fixed: (context: CostContext, model: string | null) => {
		const now = table(context);
		return (usage: Usage): number | null => usageCostOf(now, model, usage).cost;
	},
	/** Changes when the project's price file does, so a kept cost can be told stale. */
	pricesStamp: projectPricesStampOf,
};
