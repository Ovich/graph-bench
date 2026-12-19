// The project's spending cap (node-replay#D17): one cap the person sets, no period, standing until raised; every paid
// send asks `capGate` before it goes: an experiment's round or confirm, a scratch replay, a lab's changed send, a run
// gbench starts. Spent counts from when a cap was first set, split by where it went. Free sends never ask.
import { join } from "node:path";
import type { ProjectSpending } from "@graph-bench/contracts";
import { EXIT } from "@graph-bench/contracts";
import { Calls } from "../calls";
import { moneyText } from "../lib/money-text";
import type { CallRecord, Records, RunRow } from "../records";
import { runCostOf } from "./call-pricing";
import { PROJECT_PRICES_FILE } from "./consts";
import { priceTableOf } from "./price-table";

/** Where the cap is kept: the records' `meta`. */
const CAP_KEY = "spending_cap";

/** The line that sets a cap, as the refusals give it. */
export const CAP_LINE = "gbench budget <dollars> --ok '<their words>'";

type Cap = ProjectSpending["cap"];

export function capOf(records: Pick<Records, "meta">): Cap | undefined {
	const kept = records.meta.get(CAP_KEY);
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
	records.meta.set(CAP_KEY, JSON.stringify(cap));
	return cap;
}

/** An ended run's dollars do not change once its captured calls are in: read once per instance after that. */
const endedRunDollars = new WeakMap<object, Map<string, number>>();

/**
 * How long after a run's end its captured calls may still come in (the hook writes, the instance reads them): its
 * dollars are not kept before, so a run read at its end at $0 is priced again once they are (FIX10 NEW-11).
 */
const CAPTURES_SETTLED_MS = 120_000;

/** Runs a run's estimate looks back over for one that was priced. */
const PRICED_RUN_LOOKBACK = 10;

const isSettled = (run: RunRow): boolean =>
	run.endedAt !== undefined &&
	Date.now() - Date.parse(run.endedAt) > CAPTURES_SETTLED_MS;

function runDollars(records: Records, run: RunRow): number {
	const kept = endedRunDollars.get(records) ?? new Map<string, number>();
	endedRunDollars.set(records, kept);
	const key = `${run.graphId}/${run.name}`;
	const known = kept.get(key);
	if (known !== undefined) return known;
	const calls = Calls.read(records, run).map((read) => read.record);
	const dollars =
		runCostOf(priceTableOf(records.project.folder), calls).cost ?? 0;
	if (isSettled(run)) kept.set(key, dollars);
	return dollars;
}

/** What was spent since `since`, by where it went. */
function spentSince(records: Records, since: string): ProjectSpending["spent"] {
	const experiments =
		records.samples.spentSince("exp:", since) +
		records.samples.questionsSpentSince(since);
	const scratch = records.samples.spentSince("scratch/", since);
	const labs = records.tries.spentSince(Date.parse(since));
	const recordings = records.runs
		.byBenchSince(since)
		.reduce((sum, run) => sum + runDollars(records, run), 0);
	return {
		total: experiments + scratch + labs + recordings,
		experiments,
		scratch,
		labs,
		recordings,
	};
}

/** The cap and its spend; undefined while no cap is set. */
export function spendingOf(records: Records): ProjectSpending | undefined {
	const cap = capOf(records);
	if (!cap) return undefined;
	const spent = spentSince(records, cap.since);
	return { cap, spent, left: Math.max(0, cap.dollars - spent.total) };
}

/** A paid send the cap stops: why, in one line, and the line that sets or raises it. */
export interface CapRefusal {
	refused: string;
	next: string[];
	exit: typeof EXIT.refused;
}

/** The models a send names that the price table has no row for, and the person's words when they take them as $0. */
export interface UnpricedModels {
	models: readonly string[];
	/** `--unpriced-ok '<their words>'`: this send goes with those calls unpriced. */
	ok?: string;
	/** The command that sends it, given again with `--unpriced-ok`. */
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

/** A send naming a model with no price, refused: it would pass the cap as $0 (node-replay T14, from T13). */
function unpricedRefusal(
	records: Pick<Records, "project">,
	what: string,
	unpriced: UnpricedModels | undefined,
): CapRefusal | undefined {
	const model = unpriced?.models[0];
	if (!model || unpriced.ok?.trim()) return undefined;
	const named = unpriced.models.join(", ");
	return {
		refused: `${what} calls ${named}, with no price: it would pass the cap as $0; nothing sent`,
		next: [
			priceItText(records, model),
			`${unpriced.sendLine ?? "the same command"} --unpriced-ok '<their words>'`,
		],
		exit: EXIT.refused,
	};
}

/**
 * Whether a send estimated at `estimate` dollars may go; undefined when it may. `what` names the send and the
 * estimate's basis. A $0 send always goes (shakedown 2 NEW-1). A paid one needs a cap, and goes only when its cost
 * would not exceed what is left: no cap, or more than is left, refused, nothing sent. `null`: no price is known for it,
 * so it needs a cap and something left. A send whose calls name a model with no price is refused first, unless the
 * person took them as $0 for it (`unpriced.ok`).
 */
export function capGate(
	records: Records,
	estimate: number | null,
	what: string,
	unpriced?: UnpricedModels,
): CapRefusal | undefined {
	const unpricedStop = unpricedRefusal(records, what, unpriced);
	if (unpricedStop) return unpricedStop;
	if (estimate !== null && estimate <= 0) return undefined;
	const estimateWords =
		estimate === null ? "no price known" : `est. ${moneyText(estimate)}`;
	const spending = spendingOf(records);
	if (!spending)
		return {
			refused: `no spending cap set: ${what} (${estimateWords}) is paid, and nothing paid is sent before the person sets one`,
			next: [CAP_LINE],
			exit: EXIT.refused,
		};
	const most = estimate ?? 0;
	if (estimate === null ? spending.left > 0 : most <= spending.left)
		return undefined;
	return {
		refused: `over the project's cap: ${what} (${estimateWords}) with ${moneyText(spending.spent.total)} spent passes the ${moneyText(spending.cap.dollars)} cap; nothing sent`,
		next: [
			`gbench budget ${(Math.ceil((spending.spent.total + most) * 100) / 100 || 1).toFixed(2)} --ok '<their words>'`,
		],
		exit: EXIT.refused,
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
): { dollars: number; from?: string; unpricedModels: string[] } {
	const recent = records.runs.recentByBench(graphId, PRICED_RUN_LOOKBACK);
	const [last] = recent;
	if (!last) return { dollars: 0, unpricedModels: [] };
	const priced = recent
		.map((run) => ({ run, dollars: runDollars(records, run) }))
		.find((each) => each.dollars > 0);
	const basis = priced?.run ?? last;
	return {
		dollars: priced?.dollars ?? 0,
		from: `${basis.graphId}/${basis.name}`,
		unpricedModels: unpricedModelsOf(
			records,
			Calls.read(records, last).map((read) => read.record),
		),
	};
}
