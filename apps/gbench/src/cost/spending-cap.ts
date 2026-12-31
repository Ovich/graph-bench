// What the project spent today and whether a paid send may go (node-replay#D17): every one asks `capGate` first, an
// experiment's replays and questions, a lab's changed send, a run gbench starts. Spent counts from the day's midnight,
// split by where it went. Free sends never ask.
import { createHash } from "node:crypto";
import type { ProjectSpending } from "@graph-bench/contracts";
import { EXIT } from "@graph-bench/contracts";
import type { Usage } from "@graph-bench/langgraph";
import { Calls } from "../calls";
import { CallReading } from "../calls/reading";
import { moneyText } from "../lib/money-text";
import {
	type CallRecord,
	type Records,
	Records as RecordsOf,
	type RecordsReader,
	type RunFacts,
	type RunRow,
	SPENT_UNKEPT_KEY,
} from "../records";
import { Versions } from "../versions";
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

const ENDED_RUN_DOLLARS = (records: Pick<Records, "project">) =>
	`ended run dollars ${records.project.folder}`;

/** The prices a run's dollars were worked out at: the table's date and every row, the project's own included. */
const pricesMarkOf = ({ read, models }: PriceTable): string =>
	createHash("sha256")
		.update(JSON.stringify({ read, models }))
		.digest("hex")
		.slice(0, 16);

interface PricedDollars {
	prices?: string;
	dollars: Map<string, number>;
}

/** What a mere reader worked out, for as long as it reads: a purge is told to the project's own bench alone (F8). */
const pricedByReader = new WeakMap<RecordsReader, PricedDollars>();

function pricedDollarsOf(records: RecordsReader): PricedDollars {
	const none = (): PricedDollars => ({ dollars: new Map() });
	if (RecordsOf.canWrite(records))
		return RecordsOf.memoryOf(records, ENDED_RUN_DOLLARS(records), none);
	const kept = pricedByReader.get(records) ?? none();
	pricedByReader.set(records, kept);
	return kept;
}

/**
 * An ended run's dollars, by its runId, do not change once its captured calls are in: kept in the records at the prices
 * they were worked out at (P-2: a start reads them back, never prices every run again), until a purge deletes some (T93).
 */
const endedRunDollarsOf = (
	records: RecordsReader,
	prices: string,
): Map<string, number> => {
	const kept = pricedDollarsOf(records);
	if (kept.prices !== prices) {
		kept.prices = prices;
		kept.dollars = records.runDollars.pricedAt(prices);
	}
	return kept.dollars;
};

/** The prices one reading goes by, however many runs it prices: their files are read once for it. */
interface RunPricing {
	table: PriceTable;
	prices: string;
	/** The dollars of the runs known at these prices. */
	known: Map<string, number>;
}

function runPricingOf(records: RecordsReader): RunPricing {
	const table = priceTableOf(records.project.folder);
	const prices = pricesMarkOf(table);
	return { table, prices, known: endedRunDollarsOf(records, prices) };
}

/** A purge deleted captured calls or runs: every ended run's dollars read again from what is left (T93). */
export const forgetEndedRunDollars = (
	records: Pick<Records, "project" | "runDollars">,
) => {
	records.runDollars.forget();
	RecordsOf.forgetMemory(records, ENDED_RUN_DOLLARS(records));
};

/**
 * How long after a run's end its captured calls may still come in (the hook writes, the instance reads them): its
 * dollars are not kept before, so a run read at its end at $0 is priced again once they are (FIX10 NEW-11).
 */
const CAPTURES_SETTLED_MS = 120_000;

/** Runs a run's estimate looks back over for one that was priced. */
const PRICED_RUN_LOOKBACK = 10;

const isSettled = (run: RunFacts): boolean =>
	run.endedAt !== undefined &&
	Date.now() - Date.parse(run.endedAt) > CAPTURES_SETTLED_MS;

function runDollars(
	records: RecordsReader,
	run: RunFacts,
	{ table, prices, known }: RunPricing,
): number {
	const before = known.get(run.runId);
	if (before !== undefined) return before;
	const calls = CallReading.read(records, run).map((read) => read.record);
	const dollars = runCostOf(table, calls).cost ?? 0;
	if (isSettled(run)) {
		known.set(run.runId, dollars);
		if (RecordsOf.canWrite(records))
			records.runDollars.keep(run.runId, dollars, prices);
	}
	return dollars;
}

type Spent = ProjectSpending["spent"];
type Unkept = Partial<Omit<Spent, "total">>;

/** Those of today: a day's go with it. */
function unkeptOf({
	meta,
	today,
}: Pick<RecordsReader, "meta" | "today">): Unkept {
	const { day, ...unkept } = JSON.parse(
		meta.get(SPENT_UNKEPT_KEY) ?? "{}",
	) as Unkept & { day?: string };
	return day === today().startedAt ? unkept : {};
}

/** Dollars paid today with nothing of it kept, counted on the day still. */
export function countUnkept(
	records: Pick<Records, "meta" | "today">,
	where: keyof Unkept,
	dollars: number,
): void {
	if (!dollars) return;
	const unkept = unkeptOf(records);
	records.meta.set(
		SPENT_UNKEPT_KEY,
		JSON.stringify({
			...unkept,
			[where]: (unkept[where] ?? 0) + dollars,
			day: records.today().startedAt,
		}),
	);
}

/** The day's count before a delete, for `countPurged`. */
export const beforePurge = (records: Records) => ({
	day: records.today().startedAt,
	spent: spentToday(records),
});

/** Records deleted, what they cost today still counted; a midnight passed meanwhile, that day is over with its count. */
export function countPurged(
	records: Records,
	{ day, spent }: ReturnType<typeof beforePurge>,
): void {
	forgetEndedRunDollars(records);
	if (day !== records.today().startedAt) return;
	const left = spentToday(records);
	for (const where of ["experiments", "labs", "recordings"] as const)
		countUnkept(records, where, spent[where] - left[where]);
}

/**
 * T71, money never lost: the seeded runs kept before they were the bench's, made so at a start; what they cost today
 * now on its recordings, said once.
 */
export function recountSeededRuns(records: Records): void {
	const candidates = records.runs.unmarkedOfVersionPids();
	if (!candidates.length) return;
	// exact: the entry the version server's own invoke line names seeded, never the pid alone
	const seeded = Calls.captured.seededEntriesIn(records.project.captureFolder);
	const marked = records.runs.markByBench(
		candidates.flatMap(({ runId }) => (seeded.has(runId) ? [runId] : [])),
	);
	if (!marked.length) return;
	const { startedAt } = records.today();
	const pricing = runPricingOf(records);
	const dollars = marked
		.filter((run) => run.startedAt >= startedAt)
		.reduce((sum, run) => sum + runDollars(records, run, pricing), 0);
	RecordsOf.sayOnce(
		records.project.recordsFolder,
		`${marked.length} seeded run${marked.length === 1 ? "" : "s"} counted: +${moneyText(dollars)} in recordings`,
	);
}

/**
 * T25, money never lost (T48): a kept call answered with its counts but no cost is priced from the table as it is now,
 * on the call and its sample, before anything is counted. What a mere reader prices is written nowhere: the dollars of
 * those made since `since`, to add (F8).
 */
function repriceSamples(records: RecordsReader, since: string): number {
	const unpriced = records.samples.unpricedCalls();
	if (!unpriced.length) return 0;
	const table = priceTableOf(records.project.folder);
	let unwritten = 0;
	for (const { sampleId, at, n, model, usage } of unpriced) {
		const { cost } = usageCostOf(table, model, usage as Usage);
		if (cost === null) continue;
		if (RecordsOf.canWrite(records)) records.samples.reprice(sampleId, n, cost);
		else if (at >= since) unwritten += cost;
	}
	return unwritten;
}

/** The runs gbench started since then, each with its cost. */
export function runDollarsSince(records: RecordsReader, since: string) {
	const runs = records.runs.byBenchSince(since);
	if (!runs.length) return [];
	const pricing = runPricingOf(records);
	return runs.map((run) => ({
		run,
		dollars: runDollars(records, run, pricing),
	}));
}

/** What was spent today, by where it went. */
export function spentToday(records: RecordsReader): Spent {
	const { startedAt: since } = records.today();
	const repriced = repriceSamples(records, since);
	const unkept = unkeptOf(records);
	const experiments =
		(unkept.experiments ?? 0) + records.samples.spentSince(since) + repriced;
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
function spendMarkOf(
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

/** A checkout's records dropped into the project's (T15b): what they spent today counted on it, by where it went. */
export function carrySpend(from: Records, into: Records): void {
	const spent = spentToday(from);
	for (const where of ["experiments", "labs", "recordings"] as const)
		countUnkept(into, where, spent[where]);
}

/**
 * A run gbench starts, its estimate held on the cap from its gate until its own cost is in (T93): two runs started at
 * once never pass the cap together. `toRun` names the run once it started, or once a promise of it settles (none: the
 * hold goes); `release` lets go of one that never started.
 */
export interface RunHold {
	toRun(run: RunRef | Promise<RunRef | undefined>): void;
	release(): void;
}

type RunRef = Pick<RunRow, "graphId" | "name">;

interface HeldRun {
	dollars: number;
	run?: RunRef;
}

/** By the checkout each was started from. */
const heldByCheckout = (records: Records): Map<string, Set<HeldRun>> =>
	RecordsOf.memoryOf(records, "held runs", () => new Map());

function heldRunsOf(records: Records): Set<HeldRun> {
	const byCheckout = heldByCheckout(records);
	const { folder } = records.project;
	const held = byCheckout.get(folder) ?? new Set<HeldRun>();
	byCheckout.set(folder, held);
	return held;
}

/**
 * What the project's runs under way hold, in the records for the page's thread (page-apart#D4). Asked again by the
 * instance's watch: it shrinks as their calls are priced.
 */
export function keepHeldNow(records: Records): void {
	const dollars = [...heldByCheckout(records).values()].reduce(
		(sum, holds) => sum + heldDollarsOf(records, holds),
		0,
	);
	records.now.keepHeld(dollars > 0 ? { dollars } : undefined);
}

/** Holds `dollars` on the cap for a run about to start; $0 holds nothing. */
export function holdRunEstimate(records: Records, dollars: number): RunHold {
	const held: HeldRun = { dollars };
	const holds = heldRunsOf(records);
	if (dollars > 0) {
		holds.add(held);
		keepHeldNow(records);
	}
	const release = () => {
		if (holds.delete(held)) keepHeldNow(records);
	};
	return {
		toRun: (run) => {
			if (!(run instanceof Promise)) {
				held.run = run;
				return;
			}
			run.then((ran) => {
				if (ran) held.run = ran;
				else release();
			}, release);
		},
		release,
	};
}

/** What the runs under way still hold: each one's estimate less what its calls cost so far, until its cost is in. */
function heldDollarsOf(records: Records, holds = heldRunsOf(records)): number {
	if (!holds.size) return 0;
	const pricing = runPricingOf(records);
	let dollars = 0;
	for (const held of holds) {
		const run = held.run && records.runs.get(held.run);
		if (held.run && (!run || isSettled(run))) {
			holds.delete(held);
			continue;
		}
		dollars += Math.max(
			0,
			held.dollars - (run ? runDollars(records, run, pricing) : 0),
		);
	}
	return dollars;
}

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
	records: Pick<Records, "project">,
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
	{ project }: Pick<Records, "project">,
	model: string,
): string =>
	`price it: add "${model}": { "input": <$ a million tokens>, "output": <$>, "cache_read": <$>, "write_5m": <$>, "write_1h": <$> } under "prices" in ${Versions.settingsFileOf(project.folder)}`;

/** A send naming a model with no price, refused: it would pass the budget as $0 (node-replay T14, from T13). */
function unpricedRefusal(
	records: Pick<Records, "project">,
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
 * Whether a send estimated at `estimate` dollars may go; undefined when it may. `what` names the send and the
 * estimate's basis. A $0 send always goes (shakedown 2 NEW-1). A paid one needs a cap, and goes only when its cost
 * would not exceed what is left: no cap, or more than is left, refused, nothing sent. `null`: no price is known for it,
 * so it needs a cap and something left. A send whose calls name a model with no price is refused first, unless the
 * person took them as $0 for it (`unpriced.ok`). `most`: what to ask for where the estimate may fall short.
 */
export function capGate(
	records: Records,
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
	const held = heldDollarsOf(records);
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

/**
 * What a run of the graph may cost, as its newest priced run gbench started cost (FIX10 NEW-11: a newer run read at
 * $0, failed early or its calls not in yet, never lowers it); none priced yet: $0, and the run is not held to the cap
 * (the bench cannot tell a stub from the API before a call is priced). The models with no price are the newest run's.
 */
export function runEstimateOf(
	records: Records,
	graphId: string,
): {
	dollars: number;
	from: string;
	unpricedModels: string[];
	/** No run of it known, kept or not: what it costs is not known at all. */
	isFirst?: true;
} {
	const recent = records.runs.recentByBench(graphId, PRICED_RUN_LOOKBACK);
	const [last] = recent;
	if (!last)
		return {
			dollars: 0,
			from: "not kept",
			unpricedModels: [],
			isFirst: true as const,
		};
	const pricing = runPricingOf(records);
	const priced = recent
		.map((run) => ({ run, dollars: runDollars(records, run, pricing) }))
		.find((each) => each.dollars > 0);
	return {
		dollars: priced?.dollars ?? 0,
		from: `${graphId}/${(priced?.run ?? last).name}`,
		unpricedModels: unpricedModelsOf(
			records,
			CallReading.read(records, last).map((read) => read.record),
		),
	};
}
