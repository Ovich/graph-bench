// What the project spent today and whether a paid send may go (node-replay#D17), as the records say it: spent counts from
// the day's midnight, split by where it went. Free sends never ask.
import { createHash } from "node:crypto";
import type { ProjectSpending } from "@graph-bench/contracts";
import { EXIT } from "@graph-bench/contracts";
import type { Usage } from "@graph-bench/langgraph";
import { CallReading } from "../../calls/reading";
import { moneyText } from "../../lib/money-text";
import type { Pause } from "../../lib/work-slices";
import {
	type CallRecord,
	memoryOf,
	type RecordsReader,
	type RunFacts,
	SPENT_UNKEPT_KEY,
} from "../../records/reader";
import { VersionsReading } from "../../versions/reading";
import { runCostOf, usageCostOf } from "./call-pricing";
import {
	CAP_LINE,
	dayBudgetOf,
	extendLine,
	oldBudgetWords,
} from "./daily-budget";
import {
	type PriceTable,
	priceTableOf,
	projectPricesStampOf,
} from "./price-table";

/** The prices a run's dollars were worked out at: the table's date and every row, the project's own included. */
export const pricesMarkOf = ({ read, models }: PriceTable): string =>
	createHash("sha256")
		.update(JSON.stringify({ read, models }))
		.digest("hex")
		.slice(0, 16);

interface PricedDollars {
	/** The prices they were worked out at, and how many purges there had been. */
	at?: string;
	dollars: Map<string, number>;
	/** A run's that may still change, with what its calls stood at: read again only once they move. */
	unsettled: Map<string, { stamp: string; dollars: number; checkedAt: string }>;
}

/**
 * An ended run's dollars, by its runId, do not change once its captured calls are in: read back from the records at the
 * prices they were worked out at (P-2: a start never prices every run again), those not kept there yet remembered here,
 * until the prices change or a purge deletes some (T93).
 */
const endedRunDollarsOf = (
	records: RecordsReader,
	prices: string,
): PricedDollars => {
	const priced = memoryOf(
		records,
		`ended run dollars ${records.project.folder}`,
		(): PricedDollars => ({ dollars: new Map(), unsettled: new Map() }),
	);
	const at = `${prices}|${records.forgotten()}`;
	if (priced.at !== at) {
		priced.at = at;
		priced.dollars = records.runDollars.pricedAt(prices);
		priced.unsettled.clear();
	}
	return priced;
};

/** The prices one reading goes by, however many runs it prices: their files are read once for it. */
interface RunPricing {
	table: PriceTable;
	prices: string;
	/** The dollars of the runs known at these prices. */
	known: PricedDollars;
	/** What the records stood at: a run checked there is not looked at again until a write. */
	writtenAt: string;
}

function runPricingOf(records: RecordsReader): RunPricing {
	const table = priceTableOf(records.project.folder);
	const prices = pricesMarkOf(table);
	return {
		table,
		prices,
		known: endedRunDollarsOf(records, prices),
		writtenAt: records.changeMark(),
	};
}

/**
 * How long after a run's end its captured calls may still come in (the hook writes, the instance reads them): its
 * dollars are not kept before, so a run read at its end at $0 is priced again once they are (FIX10 NEW-11).
 */
const CAPTURES_SETTLED_MS = 120_000;

export const isSettled = (run: RunFacts): boolean =>
	run.endedAt !== undefined &&
	Date.now() - Date.parse(run.endedAt) > CAPTURES_SETTLED_MS;

/** A run's dollars as last worked out; none once its calls moved since. */
function knownDollars(
	records: RecordsReader,
	run: RunFacts,
	{ known, writtenAt }: RunPricing,
): number | undefined {
	const settled = known.dollars.get(run.runId);
	if (settled !== undefined) return settled;
	const held = known.unsettled.get(run.runId);
	if (!held || held.checkedAt === writtenAt) return held?.dollars;
	if (held.stamp !== CallReading.stampOf(records, run)) return undefined;
	held.checkedAt = writtenAt;
	return held.dollars;
}

function runDollars(
	records: RecordsReader,
	run: RunFacts,
	pricing: RunPricing,
): number {
	const { table, known, writtenAt } = pricing;
	const before = knownDollars(records, run, pricing);
	const isKept = known.dollars.has(run.runId) || !isSettled(run);
	if (before !== undefined && isKept) return before;
	const stamp = CallReading.stampOf(records, run);
	const dollars =
		before ??
		runCostOf(
			table,
			CallReading.read(records, run).map((read) => read.record),
		).cost ??
		0;
	if (isSettled(run)) {
		known.dollars.set(run.runId, dollars);
		known.unsettled.delete(run.runId);
	} else
		known.unsettled.set(run.runId, { stamp, dollars, checkedAt: writtenAt });
	return dollars;
}

/** What each run cost, one reading of the prices for however many are asked. */
export function runPricerOf(records: RecordsReader): (run: RunFacts) => number {
	const pricing = runPricingOf(records);
	return (run) => runDollars(records, run, pricing);
}

/** The runs gbench started since then whose dollars change no more and are not in the records yet, each with them. */
export function settledRunsUnkept(
	records: RecordsReader,
	since: string,
): { prices: string; runs: { runId: string; dollars: () => number }[] } {
	const pricing = runPricingOf(records);
	const { prices } = pricing;
	const kept = records.runDollars.pricedAt(prices);
	return {
		prices,
		runs: records.runs
			.byBenchSince(since)
			.filter((run) => isSettled(run) && !kept.has(run.runId))
			.map((run) => ({
				runId: run.runId,
				dollars: () => runDollars(records, run, pricing),
			})),
	};
}

type Spent = ProjectSpending["spent"];
export type Unkept = Partial<Omit<Spent, "total">>;

/** Those of today: a day's go with it. */
export function unkeptOf({
	meta,
	today,
}: Pick<RecordsReader, "meta" | "today">): Unkept {
	const { day, ...unkept } = JSON.parse(
		meta.get(SPENT_UNKEPT_KEY) ?? "{}",
	) as Unkept & { day?: string };
	return day === today().startedAt ? unkept : {};
}

/**
 * T25, money never lost (T48): the kept calls answered with their counts but no cost, priced from the table as it is now;
 * the machinery writes it on the call and its sample as the prices change.
 */
export function samplesPricedSince(records: RecordsReader): {
	sampleId: string;
	n: number;
	at: string;
	cost: number;
}[] {
	const unpriced = records.samples.unpricedCalls();
	if (!unpriced.length) return [];
	const table = priceTableOf(records.project.folder);
	return unpriced.flatMap(({ sampleId, at, n, model, usage }) => {
		const { cost } = usageCostOf(table, model, usage as Usage);
		return cost === null ? [] : [{ sampleId, at, n, cost }];
	});
}

/** The runs gbench started since then, each with its cost. */
export function runDollarsSince(records: RecordsReader, since: string) {
	const runs = records.runs.byBenchSince(since);
	if (!runs.length) return [];
	const dollarsOf = runPricerOf(records);
	return runs.map((run) => ({ run, dollars: dollarsOf(run) }));
}

/** The dollars of the runs gbench started since then worked out and kept, a slice at a time; none with no budget to count them on. */
export async function readRunDollarsAhead(
	records: RecordsReader,
	since: string,
	pause: Pause,
): Promise<void> {
	if (!dayBudgetOf(records)) return;
	const pricing = runPricingOf(records);
	for (const run of records.runs.byBenchSince(since)) {
		await pause();
		if (knownDollars(records, run, pricing) !== undefined) continue;
		await CallReading.readAhead(records, run, pause);
		runDollars(records, run, pricing);
	}
}

/** What was spent today, by where it went. */
export function spentToday(records: RecordsReader): Spent {
	const { startedAt: since } = records.today();
	// counted though not written yet
	const priced = samplesPricedSince(records)
		.filter(({ at }) => at >= since)
		.reduce((sum, { cost }) => sum + cost, 0);
	const unkept = unkeptOf(records);
	const experiments =
		(unkept.experiments ?? 0) + records.samples.spentSince(since) + priced;
	const labs = (unkept.labs ?? 0) + records.tries.spentSince(Date.parse(since));
	const recordings = runDollarsSince(records, since).reduce(
		(sum, { dollars }) => sum + dollars,
		unkept.recordings ?? 0,
	);
	return {
		total: experiments + labs + recordings,
		experiments,
		labs,
		recordings,
	};
}

/** Today's budget and its spend; undefined while none is set. */
export function spendingOf(
	records: RecordsReader,
): ProjectSpending | undefined {
	// P-2: the poll and the experiments overview each read it; summed once per change of what it is read from
	return spendKept(records, "spending", () => spendingNow(records));
}

/** Worked out once per change of what the spend is read from. */
export const spendKept = <Value>(
	records: RecordsReader,
	name: string,
	read: () => Value,
	/** Its runs count from here on; today's alone unless told. */
	from?: string,
): Value =>
	records.keptUntilChanged(name, read, () => spendMarkOf(records, from));

/**
 * G-2: what the spend is read from: its tables, the bench's runs since midnight or `from`, the settings file, and, while one of them may still take
 * calls (open, or its captures not yet settled), every write; a recording of the app's runs moves none of it.
 */
export function spendMarkOf(
	records: RecordsReader,
	from = records.today().startedAt,
): string {
	const { startedAt: since } = records.today();
	const bench = records.runs.benchRunsSince(from);
	const isSettling =
		bench.open > 0 ||
		(bench.lastEndedAt !== undefined &&
			Date.now() - Date.parse(bench.lastEndedAt) <= CAPTURES_SETTLED_MS);
	return `${records.markOf("spend")}|${since}|${bench.stamp}|${isSettling ? records.changeMark() : ""}|${projectPricesStampOf(records.project.folder)}`;
}

function spendingNow(records: RecordsReader): ProjectSpending | undefined {
	const budget = dayBudgetOf(records);
	if (!budget) return undefined;
	const { at: _at, ...given } = budget;
	const spent = spentToday(records);
	return {
		...given,
		spent,
		left: Math.max(0, limitOf(budget) - spent.total),
		startsAgainAt: records.today().endsAt,
	};
}

/** What may be spent today in all: `$0.70` and `$1.40` are `$2.10`, never a hair under it. */
export const limitOf = ({
	aDay,
	extension,
}: Pick<ProjectSpending, "aDay" | "extension">): number =>
	Math.round((aDay + extension) * 1e6) / 1e6;

/** `$15.00`, `$15.00 + $10.00 extension`. */
export const budgetWords = ({
	aDay,
	extension,
}: Pick<ProjectSpending, "aDay" | "extension">): string =>
	`${moneyText(aDay)}${extension ? ` + ${moneyText(extension)} extension` : ""}`;

/** A paid send the cap stops: why, in one line, and the line that sets or raises it. */
export interface CapRefusal {
	refused: string;
	next: string[];
	exit: typeof EXIT.refused;
	/** The dollars today's budget would have to be in all to let it go, in whole cents; none where none is set. */
	needs?: number;
}

/** The models a send names that the price table has no row for, and the person's words when they take them as $0. */
export interface UnpricedModels {
	models: readonly string[];
	/** `--ok '<their words>'`: this send goes with those calls unpriced. */
	ok?: string;
	/** The command that sends it, given again with `--ok`. */
	sendLine?: string;
}

/** The models of these recorded calls with no price in the table, once each. */
export function unpricedModelsOf(
	records: Pick<RecordsReader, "project">,
	calls: readonly CallRecord[],
): string[] {
	const table = priceTableOf(records.project.folder);
	return [
		...new Set(
			calls.flatMap((call) =>
				call.kind === "model" && call.model && !table.rowOf(call.model)
					? [call.model]
					: [],
			),
		),
	];
}

/** How a model is given its price. */
export const priceItText = (
	{ project }: Pick<RecordsReader, "project">,
	model: string,
): string =>
	`price it: add "${model}": { "input": <$ a million tokens>, "output": <$>, "cache_read": <$>, "write_5m": <$>, "write_1h": <$> } under "prices" in ${VersionsReading.settingsFileOf(project.folder)}`;

/** A send naming a model with no price, refused: it would pass the budget as $0 (node-replay T14, from T13). */
function unpricedRefusal(
	records: Pick<RecordsReader, "project">,
	what: string,
	unpriced: UnpricedModels | undefined,
): CapRefusal | undefined {
	const model = unpriced?.models[0];
	if (!model || unpriced.ok?.trim()) return undefined;
	const named = unpriced.models.join(", ");
	return {
		refused: `${what} calls ${named}, with no price: it would pass the budget as $0; nothing sent`,
		next: [
			priceItText(records, model),
			`${unpriced.sendLine ?? "the same command"} --ok '<their words>'`,
		],
		exit: EXIT.refused,
	};
}

/**
 * Whether a send estimated at `estimate` dollars may go, `held` dollars being held by the runs under way; undefined when
 * it may. `what` names the send and the
 * estimate's basis. A $0 send always goes (shakedown 2 NEW-1). A paid one needs a cap, and goes only when its cost
 * would not exceed what is left: no cap, or more than is left, refused, nothing sent. `null`: no price is known for it,
 * so it needs a cap and something left. A send whose calls name a model with no price is refused first, unless the
 * person took them as $0 for it (`unpriced.ok`). `most`: what to ask for where the estimate may fall short.
 */
export function refusedByCap(
	records: RecordsReader,
	held: number,
	estimate: number | null,
	what: string,
	unpriced?: UnpricedModels,
	most = estimate ?? 0,
): CapRefusal | undefined {
	const unpricedStop = unpricedRefusal(records, what, unpriced);
	if (unpricedStop) return unpricedStop;
	if (estimate !== null && estimate <= 0) return undefined;
	const estimateWords =
		estimate === null ? "no price known" : `est. ${moneyText(estimate)}`;
	const spending = spendingOf(records);
	if (!spending)
		return {
			refused: `no budget set: ${what} (${estimateWords}) is paid, and nothing paid is sent before the person gives a daily one${oldBudgetWords(records)}`,
			next: [CAP_LINE],
			exit: EXIT.refused,
		};
	const left = spending.left - held;
	if (estimate === null ? left > 0 : estimate <= left) return undefined;
	const limit = limitOf(spending);
	const cents = Math.ceil((spending.spent.total + held + most) * 100) / 100;
	const needs = estimate === null ? Math.max(cents, limit + 1) : cents;
	const next = extendLine(records, needs);
	const heldWords =
		held > 0 ? ` and ${moneyText(held)} held by runs under way` : "";
	return {
		refused: `over the project's budget: ${what} (${estimateWords}) with ${moneyText(spending.spent.total)} spent today${heldWords} passes the day's ${budgetWords(spending)}, which only the person extends; it starts again at midnight; nothing sent`,
		next: [next],
		exit: EXIT.refused,
		needs,
	};
}
