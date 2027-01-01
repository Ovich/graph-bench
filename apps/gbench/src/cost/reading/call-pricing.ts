// A call's and a run's cost (cost-cache#D3, #D13): the reported usage × the model's row, per million; the second
// tier when the prompt (`Usage.input`) is over the row's threshold; × 1.1 for US-only inference; a write whose split
// was not reported priced as 5 min writes. Nothing stored: computed when read (D19).
import {
	type CallCost,
	type CostWhy,
	type DollarsByKind,
	isModelCall,
	type NodeCost,
	type RunCost,
} from "@graph-bench/contracts";
import { ChatUsage, type Usage } from "@graph-bench/langgraph";
import type { CallRecord } from "../../records/reader";
import type { PriceColumns, PriceRow } from "../../versions";
import { TOKENS_PER_PRICE, US_GEO, US_GEO_FACTOR } from "./consts";
import type { PriceTable } from "./price-table";

const sumOf = (values: number[]) => values.reduce((sum, v) => sum + v, 0);

export const usageOfCall = (call: CallRecord): Usage =>
	ChatUsage.of(call.usage, call.responseUsage);

const fromState = (call: CallRecord) => call.source === "state";

function unpriced(why: CostWhy): CallCost {
	return { cost: null, why, tier: 1, geo: 1, splitNotReported: false };
}

function whyUnpriced(
	call: CallRecord,
	usage: Usage,
	table: PriceTable,
): CostWhy | null {
	if (usage.reported === "none")
		return fromState(call) ? "no usage in state" : "no usage";
	if (!call.model) return fromState(call) ? "model not in state" : "no price";
	return table.rowOf(call.model) ? null : "no price";
}

/** A usage's dollars in its four parts, each × `geo`. */
function dollarsByKindOf(
	usage: Usage,
	prices: PriceColumns,
	geo: number,
): DollarsByKind {
	const split =
		usage.split === "not reported"
			? { fiveMin: usage.written, oneHour: 0 }
			: usage.split;
	const dollars = (tokensTimesPrice: number) =>
		(tokensTimesPrice / TOKENS_PER_PRICE) * geo;
	return {
		read: dollars(usage.read * prices.cache_read),
		written: dollars(
			split.fiveMin * prices.write_5m + split.oneHour * prices.write_1h,
		),
		plain: dollars(usage.plain * prices.input),
		output: dollars(usage.output * prices.output),
	};
}

const totalOf = (dollars: DollarsByKind) =>
	dollars.read + dollars.written + dollars.plain + dollars.output;

/** The parts of several priced items, added kind by kind. */
function addDollars(items: DollarsByKind[]): DollarsByKind {
	return {
		read: sumOf(items.map((each) => each.read)),
		written: sumOf(items.map((each) => each.written)),
		plain: sumOf(items.map((each) => each.plain)),
		output: sumOf(items.map((each) => each.output)),
	};
}

/** The prices a call was billed at: the row's own, or those over its long-context line. */
const pricesAt = (row: PriceRow, tier: CallCost["tier"]): PriceColumns =>
	tier === 2 && row.tier2 ? row.tier2 : row;

/** What a call's cache write alone cost (a double write's, cost-cache#D16); null when not priced. */
export function writeCostOf(
	table: PriceTable,
	call: CallRecord,
): number | null {
	const usage = usageOfCall(call);
	const priced = callCostOf(table, call);
	const row = table.rowOf(call.model);
	if (priced.cost === null || !row) return null;
	const prices = pricesAt(row, priced.tier);
	return dollarsByKindOf(usage, prices, priced.geo).written;
}

/** What reading these tokens of a call's write, or of those it sent uncached, instead would have saved; null when not priced. */
export function readInsteadOf(
	table: PriceTable,
	call: CallRecord,
	tokens: { written: number; plain: number },
): number | null {
	const cost = writeCostOf(table, call);
	const row = table.rowOf(call.model);
	if (cost === null || !row) return null;
	const { tier, geo } = callCostOf(table, call);
	const prices = pricesAt(row, tier);
	const read = (prices.cache_read * geo) / TOKENS_PER_PRICE;
	const input = (prices.input * geo) / TOKENS_PER_PRICE;
	const write = tokens.written && cost / usageOfCall(call).written;
	return tokens.written * (write - read) + tokens.plain * (input - read);
}

/** What writing these tokens of a call for 1 h costs over writing them for 5 min; null when not priced. */
export function longerWriteOf(
	table: PriceTable,
	call: CallRecord,
	tokens: number,
): number | null {
	const { cost, tier, geo } = callCostOf(table, call);
	const row = table.rowOf(call.model);
	if (cost === null || !row) return null;
	const prices = pricesAt(row, tier);
	return (
		(tokens * (prices.write_1h - prices.write_5m) * geo) / TOKENS_PER_PRICE
	);
}

/** What the cache changed in a call's price (the Cache tool's figures): reads saved against the input price, the write premium over it; null when not priced. */
export function cacheEffectOf(
	table: PriceTable,
	call: CallRecord,
): { saved: number; onWrites: number } | null {
	const usage = usageOfCall(call);
	const priced = callCostOf(table, call);
	const row = table.rowOf(call.model);
	if (priced.cost === null || !row) return null;
	const prices = pricesAt(row, priced.tier);
	const split =
		usage.split === "not reported"
			? { fiveMin: usage.written, oneHour: 0 }
			: usage.split;
	const per = priced.geo / TOKENS_PER_PRICE;
	return {
		saved: usage.read * (prices.input - prices.cache_read) * per,
		onWrites:
			(split.fiveMin * (prices.write_5m - prices.input) +
				split.oneHour * (prices.write_1h - prices.input)) *
			per,
	};
}

export function callCostOf(table: PriceTable, call: CallRecord): CallCost {
	const usage = usageOfCall(call);
	// D15, §6: a call the provider refused has no cost and no why: its failure says it
	if (call.state === "failed")
		return { cost: null, tier: 1, geo: 1, splitNotReported: false };
	const why = whyUnpriced(call, usage, table);
	if (why !== null) return unpriced(why);
	return usageCostOf(table, call.model, usage);
}

/** A usage priced by its model's row (call-labs#D16: a lab's try, read from the API's own usage). */
export function usageCostOf(
	table: PriceTable,
	model: string | null | undefined,
	usage: Usage,
): CallCost {
	if (usage.reported === "none") return unpriced("no usage");
	const row = table.rowOf(model ?? undefined);
	if (!row) return unpriced("no price");
	const tier2 =
		row.tier2 && (usage.input ?? 0) > row.tier2.over ? row.tier2 : null;
	const geo = usage.inferenceGeo === US_GEO ? US_GEO_FACTOR : 1;
	const dollars = dollarsByKindOf(usage, tier2 ?? row, geo);
	return {
		cost: totalOf(dollars),
		dollars,
		tier: tier2 ? 2 : 1,
		geo,
		splitNotReported: usage.split === "not reported" && usage.written > 0,
	};
}

const pricedSum = (costs: (number | null)[]): number | null => {
	const priced = costs.filter((cost): cost is number => cost !== null);
	return priced.length ? sumOf(priced) : null;
};

/** A model call as a sum counts it. */
export interface PricedCall {
	/** The graph whose node made it, where the calls of several are summed: each its own nodes. */
	graphId?: string;
	path: string[];
	usage: Pick<Usage, "input" | "output" | "read" | "written" | "plain">;
	cost: number | null;
	dollars?: DollarsByKind;
	why?: CostWhy;
}

/** What these model calls cost, together and by node. */
export function costOfCalls(priced: PricedCall[]): Omit<
	RunCost,
	"fromState" | "perNode"
> & {
	perNode: (NodeCost & Pick<PricedCall, "graphId">)[];
} {
	const input = sumOf(priced.map(({ usage }) => usage.input ?? 0));
	const read = sumOf(priced.map(({ usage }) => usage.read));
	const cost = priced.length === 0 ? 0 : pricedSum(priced.map((p) => p.cost));
	const pricedDollars = (entries: PricedCall[]) =>
		entries.flatMap((entry) => (entry.dollars ? [entry.dollars] : []));
	const dollars = pricedDollars(priced);
	const byNode = Map.groupBy(priced, ({ graphId = "", path }) =>
		[graphId, ...path].join("/"),
	);
	const perNode = [...byNode.values()].map((entries) => {
		const nodeCost = pricedSum(entries.map((entry) => entry.cost));
		const why = entries.find((entry) => entry.cost === null)?.why;
		const [{ graphId, path }] = entries as [PricedCall];
		return {
			...(graphId === undefined ? {} : { graphId }),
			path,
			...(nodeCost === null && why ? { why } : {}),
			calls: entries.length,
			cost: nodeCost,
			...(nodeCost === null
				? {}
				: { dollars: addDollars(pricedDollars(entries)) }),
			share: cost && nodeCost ? nodeCost / cost : 0,
			read: sumOf(entries.map((entry) => entry.usage.read)),
			written: sumOf(entries.map((entry) => entry.usage.written)),
			plain: sumOf(entries.map((entry) => entry.usage.plain)),
			output: sumOf(entries.map((entry) => entry.usage.output)),
		};
	});
	perNode.sort((a, b) => (b.cost ?? -1) - (a.cost ?? -1));
	return {
		cost,
		...(dollars.length ? { dollars: addDollars(dollars) } : {}),
		calls: priced.length,
		notPriced: priced.filter((entry) => entry.cost === null).length,
		input,
		output: sumOf(priced.map(({ usage }) => usage.output)),
		readShare: input > 0 ? read / input : null,
		perNode,
	};
}

export function runCostOf(table: PriceTable, calls: CallRecord[]): RunCost {
	const models = calls.filter(isModelCall);
	return {
		...costOfCalls(
			models.map((call) => {
				const { cost, dollars, why } = callCostOf(table, call);
				return {
					path: call.path,
					usage: usageOfCall(call),
					cost,
					dollars,
					why,
				};
			}),
		),
		fromState: models.some(fromState),
	};
}
