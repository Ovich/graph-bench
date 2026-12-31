// What changes what the day has spent, and the one gate of a paid send (node-replay#D17): every one asks `capGate` first,
// an experiment's replays and questions, a lab's changed send, a run gbench starts. What was spent is read by `reading/`.
import { Calls } from "../calls";
import { CallReading } from "../calls/reading";
import { moneyText } from "../lib/money-text";
import {
	type Records,
	Records as RecordsOf,
	type RunRow,
	SPENT_UNKEPT_KEY,
} from "../records";
import {
	type CapRefusal,
	isSettled,
	refusedByCap,
	runPricerOf,
	samplesPricedSince,
	spentToday,
	type Unkept,
	type UnpricedModels,
	unkeptOf,
	unpricedModelsOf,
} from "./reading/day-spending";

/** Runs a run's estimate looks back over for one that was priced. */
const PRICED_RUN_LOOKBACK = 10;

/** A purge deleted captured calls or runs: every ended run's dollars read again from what is left (T93). */
export const forgetEndedRunDollars = (records: Pick<Records, "runDollars">) =>
	records.runDollars.forget();

/** Every kept call that had no price when it came, priced now, on the call and its sample (T25). */
export function repriceSamples(records: Records): void {
	for (const { sampleId, n, cost } of samplesPricedSince(records))
		records.samples.reprice(sampleId, n, cost);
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
	const dollarsOf = runPricerOf(records);
	const dollars = marked
		.filter((run) => run.startedAt >= startedAt)
		.reduce((sum, run) => sum + dollarsOf(run), 0);
	RecordsOf.sayOnce(
		records.project.recordsFolder,
		`${marked.length} seeded run${marked.length === 1 ? "" : "s"} counted: +${moneyText(dollars)} in recordings`,
	);
}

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
	const dollarsOf = runPricerOf(records);
	let dollars = 0;
	for (const held of holds) {
		const run = held.run && records.runs.get(held.run);
		if (held.run && (!run || isSettled(run))) {
			holds.delete(held);
			continue;
		}
		dollars += Math.max(0, held.dollars - (run ? dollarsOf(run) : 0));
	}
	return dollars;
}

/** Whether a paid send may go, what the runs under way hold counted; undefined when it may (`refusedByCap`). */
export function capGate(
	records: Records,
	estimate: number | null,
	what: string,
	unpriced?: UnpricedModels,
	most?: number,
): CapRefusal | undefined {
	repriceSamples(records);
	return refusedByCap(
		records,
		heldDollarsOf(records),
		estimate,
		what,
		unpriced,
		most,
	);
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
	const dollarsOf = runPricerOf(records);
	const priced = recent
		.map((run) => ({ run, dollars: dollarsOf(run) }))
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
