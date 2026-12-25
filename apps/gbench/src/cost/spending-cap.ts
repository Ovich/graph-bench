// The project's spending cap (node-replay#D17): one cap the person sets, no period, standing until raised; every paid
// send asks `capGate` before it goes: an experiment's replays and questions, a lab's changed send, a run
// gbench starts. Spent counts from when a cap was first set, split by where it went. Free sends never ask.
import { createHash } from "node:crypto";
import { join } from "node:path";
import type { ProjectSpending } from "@graph-bench/contracts";
import { EXIT } from "@graph-bench/contracts";
import type { Usage } from "@graph-bench/langgraph";
import { Calls } from "../calls";
import { askLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import {
	type CallRecord,
	type Records,
	Records as RecordsOf,
	type RecordsReader,
	type RunFacts,
	type RunRow,
	SPEND_RESET_KEY,
	SPENDING_CAP_KEY,
	SPENT_ON_DROPPED_KEY,
	SPENT_UNKEPT_KEY,
	UNKEPT_RUN_KEY,
} from "../records";
import { runCostOf, usageCostOf } from "./call-pricing";
import { PROJECT_PRICES_FILE } from "./consts";
import {
	type PriceTable,
	priceTableOf,
	projectPricesStampOf,
} from "./price-table";

/** The line that sets a cap, as the refusals give it. */
export const CAP_LINE = "gbench budget <dollars> --ok '<their words>'";

type Cap = ProjectSpending["cap"];

export function capOf(records: Pick<RecordsReader, "meta">): Cap | undefined {
	const kept = records.meta.get(SPENDING_CAP_KEY);
	return kept ? (JSON.parse(kept) as Cap) : undefined;
}

/** Sets the cap; what was spent keeps counting from the first cap's time. */
export function setCap(
	records: Pick<Records, "meta">,
	dollars: number,
	ok: string,
	at: string,
): Cap {
	const cap: Cap = { dollars, ok, at, since: capOf(records)?.since ?? at };
	records.meta.set(SPENDING_CAP_KEY, JSON.stringify(cap));
	return cap;
}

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

function runDollars(records: RecordsReader, run: RunFacts): number {
	const table = priceTableOf(records.project.folder);
	const prices = pricesMarkOf(table);
	const kept = endedRunDollarsOf(records, prices);
	const known = kept.get(run.runId);
	if (known !== undefined) return known;
	const calls = Calls.read(records, run).map((read) => read.record);
	const dollars = runCostOf(table, calls).cost ?? 0;
	if (isSettled(run)) {
		kept.set(run.runId, dollars);
		if (RecordsOf.canWrite(records))
			records.runDollars.keep(run.runId, dollars, prices);
	}
	return dollars;
}

type Spent = ProjectSpending["spent"];
type Unkept = Partial<Omit<Spent, "total">>;

const unkeptOf = ({ meta }: Pick<RecordsReader, "meta">): Unkept =>
	JSON.parse(meta.get(SPENT_UNKEPT_KEY) ?? "{}") as Unkept;

/** Dollars paid with nothing of it kept, counted on the cap from when one is set. */
export function countUnkept(
	records: Pick<Records, "meta">,
	where: keyof Unkept,
	dollars: number,
): void {
	if (!dollars || !capOf(records)) return;
	const unkept = unkeptOf(records);
	records.meta.set(
		SPENT_UNKEPT_KEY,
		JSON.stringify({ ...unkept, [where]: (unkept[where] ?? 0) + dollars }),
	);
}

/** Records deleted, what they cost still counted: `before`, the budget's count taken before any delete. */
export function countPurged(records: Records, before: Spent | undefined): void {
	forgetEndedRunDollars(records);
	const left = spendingOf(records)?.spent;
	if (!before || !left) return;
	for (const where of ["experiments", "labs", "recordings"] as const)
		countUnkept(records, where, before[where] - left[where]);
}

/** A run with recording off, ended: its dollars counted, and what its graph's next one may cost. */
export function countUnkeptRun(
	records: Pick<Records, "meta">,
	graphId: string,
	dollars: number,
): void {
	if (!dollars) return;
	records.meta.set(`${UNKEPT_RUN_KEY}:${graphId}`, String(dollars));
	countUnkept(records, "recordings", dollars);
}

/**
 * T71, money never lost: the seeded runs kept before they were the bench's, made so at a start; what they cost since
 * the cap now on its recordings, said once.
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
	const since = capOf(records)?.since;
	const dollars = marked
		.filter((run) => since !== undefined && run.startedAt >= since)
		.reduce((sum, run) => sum + runDollars(records, run), 0);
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

/** What was spent since `since`, by where it went. */
function spentSince(
	records: RecordsReader,
	since: string,
): ProjectSpending["spent"] {
	const repriced = repriceSamples(records, since);
	const unkept = unkeptOf(records);
	const experiments =
		(unkept.experiments ?? 0) +
		records.samples.spentSince(since) +
		repriced +
		Number(records.meta.get(SPENT_ON_DROPPED_KEY) ?? 0);
	const labs = (unkept.labs ?? 0) + records.tries.spentSince(Date.parse(since));
	const recordings = records.runs
		.byBenchSince(since)
		.reduce(
			(sum, run) => sum + runDollars(records, run),
			unkept.recordings ?? 0,
		);
	return {
		total: experiments + labs + recordings,
		experiments,
		labs,
		recordings,
	};
}

/** The cap and its spend; undefined while no cap is set. */
export function spendingOf(
	records: RecordsReader,
): ProjectSpending | undefined {
	// P-2: the poll and the experiments overview each read it; summed once per change of what it is read from
	return records.keptUntilChanged(
		"spending",
		() => spendingNow(records),
		() => spendMarkOf(records),
	);
}

/**
 * G-2: what the spend is read from: its tables, the bench's runs since the cap, and, while one of them may still take
 * calls (open, or its captures not yet settled), every write; a recording of the app's runs moves none of it.
 */
function spendMarkOf(records: RecordsReader): string {
	const since = capOf(records)?.since ?? "";
	const bench = records.runs.benchRunsSince(since);
	const isSettling =
		bench.open > 0 ||
		(bench.lastEndedAt !== undefined &&
			Date.now() - Date.parse(bench.lastEndedAt) <= CAPTURES_SETTLED_MS);
	return `${records.markOf("spend")}|${since}|${bench.stamp}|${isSettling ? records.changeMark() : ""}|${projectPricesStampOf(records.project.folder)}`;
}

function spendingNow(records: RecordsReader): ProjectSpending | undefined {
	const cap = capOf(records);
	if (!cap) return undefined;
	const spent = spentSince(records, cap.since);
	const before = records.samples.spentBefore(cap.since);
	const resetAt = records.meta.get(SPEND_RESET_KEY);
	return {
		cap,
		spent,
		...(before > 0 ? { before } : {}),
		left: Math.max(0, cap.dollars - spent.total),
		...(resetAt && resetAt > cap.since ? { countedFrom: resetAt } : {}),
	};
}

/** `purge --all` deleted what was spent with every record: the budget counts from nothing from `at`, said so. */
export function countSpendFromNothing(
	records: Pick<Records, "meta">,
	at: string,
): void {
	records.meta.set(SPEND_RESET_KEY, at);
}

/**
 * A checkout's records dropped into the project's (T15b): what they spent since the project's cap counted on it, by
 * where it went; their cap taken where the project has none.
 */
export function carrySpend(from: Records, into: Records): void {
	const cap = capOf(into) ?? capOf(from);
	if (!cap) return;
	into.meta.set(SPENDING_CAP_KEY, JSON.stringify(cap));
	const spent = spentSince(from, cap.since);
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

const heldRunsOf = (records: Records): Set<HeldRun> =>
	RecordsOf.memoryOf(
		records,
		`held runs ${records.project.folder}`,
		() => new Set<HeldRun>(),
	);

/** Holds `dollars` on the cap for a run about to start; $0 holds nothing. */
export function holdRunEstimate(records: Records, dollars: number): RunHold {
	const held: HeldRun = { dollars };
	if (dollars > 0) heldRunsOf(records).add(held);
	const release = () => {
		heldRunsOf(records).delete(held);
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
function heldDollarsOf(records: Records): number {
	const holds = heldRunsOf(records);
	let dollars = 0;
	for (const held of holds) {
		const run = held.run && records.runs.get(held.run);
		if (held.run && (!run || isSettled(run))) {
			holds.delete(held);
			continue;
		}
		dollars += Math.max(0, held.dollars - (run ? runDollars(records, run) : 0));
	}
	return dollars;
}

/** The person's yes to a cap of so much, asked for. */
export const raiseLine = (dollars: number): string =>
	askLine("budget", dollars.toFixed(2));

/** A paid send the cap stops: why, in one line, and the line that sets or raises it. */
export interface CapRefusal {
	refused: string;
	next: string[];
	exit: typeof EXIT.refused;
	/** The cap that would let it go, in whole cents; none where no figure is known. */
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
	`price it: add "${model}": { "input": <$ a million tokens>, "output": <$>, "cache_read": <$>, "write_5m": <$>, "write_1h": <$> } under "models" in ${join(project.folder, PROJECT_PRICES_FILE)}`;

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
			refused: `no budget set: ${what} (${estimateWords}) is paid, and nothing paid is sent before the person sets one`,
			next: [CAP_LINE],
			exit: EXIT.refused,
		};
	const held = heldDollarsOf(records);
	const left = spending.left - held;
	if (estimate === null ? left > 0 : estimate <= left) return undefined;
	const needs =
		Math.ceil((spending.spent.total + held + most) * 100) / 100 || 1;
	const heldWords =
		held > 0 ? ` and ${moneyText(held)} held by runs under way` : "";
	return {
		refused: `over the project's budget: ${what} (${estimateWords}) with ${moneyText(spending.spent.total)} spent${heldWords} passes the ${moneyText(spending.cap.dollars)} budget, which only the person raises, to $${needs.toFixed(2)} for this; nothing sent`,
		next: [raiseLine(needs)],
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
	const unkept = Number(records.meta.get(`${UNKEPT_RUN_KEY}:${graphId}`) ?? 0);
	if (!last)
		return {
			dollars: unkept,
			from: "not kept",
			unpricedModels: [],
			...(unkept ? {} : { isFirst: true as const }),
		};
	const priced = recent
		.map((run) => ({ run, dollars: runDollars(records, run) }))
		.find((each) => each.dollars > 0);
	const isUnkept = unkept > (priced?.dollars ?? 0);
	return {
		dollars: isUnkept ? unkept : (priced?.dollars ?? 0),
		from: isUnkept ? "not kept" : `${graphId}/${(priced?.run ?? last).name}`,
		unpricedModels: unpricedModelsOf(
			records,
			Calls.read(records, last).map((read) => read.record),
		),
	};
}
