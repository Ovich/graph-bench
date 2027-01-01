// cache (cost-cache plan §3 cache): each call's outcome, cause and the rules it breaks, found after the fact from
// every call of the project still inside a prefix's lifetime (D14–D17). Imports neither runs/, discovery/ nor
// instance/; prices through cost/. Nothing stored (D19).
import {
	type CacheCall,
	type CacheRun,
	callNumberOf,
	type ExpiredCache,
	type VerbAnswer,
} from "@graph-bench/contracts";
import type { RunFacts } from "../../calls/reading";
import {
	type CostContext,
	CostReading,
	callCostText,
	dollarsByKindText,
	usageOfCall,
} from "../../cost/reading";
import type { Pause } from "../../lib/work-slices";
import type {
	RecordsReader,
	RunFacts as RunFactsOfRecords,
	RunRow,
} from "../../records/reader";
import { cacheLensOf, expiredText } from "./cache-lens";
import {
	cacheRunOf,
	expiredTokensOf,
	savedWithAnHourOf,
} from "./cache-reading";
import { CallsAround, CallsIndex, callsAroundIn } from "./calls-index";
import {
	callsOfRuns,
	projectCallsOf,
	readAheadProjectCalls,
	readRunCalls,
	windowOf,
} from "./project-calls";

function ofRun(
	context: CostContext,
	run: RunRow,
	options: { node?: string } = {},
): CacheRun {
	return cacheRunOf(
		run,
		// G-2: the calls near the run, never every run's
		callsAroundIn(projectCallsOf(context.records, usageOfCall, run)),
		CostReading.pricer(context),
		options.node,
	);
}

/** `--cache [--node <path>]`. */
function show(
	context: CostContext,
	run: RunRow,
	options: { node?: string } = {},
): VerbAnswer {
	return cacheLensOf(context, run, ofRun(context, run, options));
}

/** Each call's facts for calls/' rows and header (cost-cache §3 *Composition*). */
const facts = (context: CostContext, run: RunRow): RunFacts =>
	factsIn(ofRun(context, run));

/**
 * The caches of many runs, each as `ofRun` reads it, over one index of the calls of `heads`: every run under way in a
 * window of theirs, newest first (`headsBetween`). `pause` lets the others in between two pieces of the work.
 */
async function ofRuns(
	records: RecordsReader,
	heads: RunFactsOfRecords[],
	pause: Pause,
): Promise<(run: RunFactsOfRecords) => CacheRun> {
	const calls = callsOfRuns(records, heads, usageOfCall);
	await pause();
	const index = new CallsIndex(calls);
	await pause();
	const pricer = CostReading.pricer({ records });
	return (run) => {
		const { from, to } = windowOf(run);
		const isNear = (other: RunFactsOfRecords) =>
			other.startedAt <= to && (other.endedAt ?? to) >= from;
		return cacheRunOf(run, new CallsAround(index, isNear), pricer, undefined);
	};
}

/** What had expired over many runs, the dearer writes counted over every call near them, never once a run. */
function expiredOver(
	records: RecordsReader,
	runs: { run: RunFactsOfRecords; calls: CacheCall[] }[],
): ExpiredCache | undefined {
	const having = runs.flatMap(({ run, calls }) => {
		const its = calls.filter((call) => call.expired);
		return its.length ? [{ run, calls: its }] : [];
	});
	if (!having.length) return undefined;
	const windows = runs.map(({ run }) => windowOf(run));
	const from = windows.map((window) => window.from).sort()[0] ?? "";
	const to =
		windows
			.map((window) => window.to)
			.sort()
			.at(-1) ?? "";
	const around = new CallsAround(
		new CallsIndex(
			callsOfRuns(records, records.runs.headsBetween(from, to), usageOfCall),
		),
	);
	const expired = having.flatMap(({ run, calls }) => {
		const tokens = new Map(calls.map((call) => [call.call, call.expired ?? 0]));
		return around.ofRun(run).flatMap((entry) => {
			const its = tokens.get(callNumberOf(entry.call.n ?? 0));
			return its ? [{ entry, tokens: its }] : [];
		});
	});
	return {
		...expiredTokensOf(having.flatMap(({ calls }) => calls)),
		saved: savedWithAnHourOf(expired, around, CostReading.pricer({ records })),
	};
}

/** A cache reading as the facts calls/' rows take. */
function factsIn(cache: CacheRun): RunFacts {
	return new Map(
		cache.calls.map((call) => [
			call.call,
			{
				outcome: call.outcome,
				cause: call.cause,
				read: call.read,
				written: call.written,
				split: call.split,
				cost: call.cost,
				costText: callCostText(call.cost),
				...(call.cost.dollars
					? { costByKindText: dollarsByKindText(call.cost.dollars) }
					: {}),
			},
		]),
	);
}

/** P-2: the project's calls read ahead after a start, a slice at a time, for the first run the page opens. */
const readAhead = (context: CostContext): Promise<void> =>
	readAheadProjectCalls(context.records, usageOfCall);

export const CacheReading = {
	ofRun,
	show,
	facts,
	factsIn,
	ofRuns,
	expiredOver,
	expiredText,
	/** When a run's cache is read from and to: what moves in between may move it. */
	windowOf,
	/** One run's calls read for `ofRuns`, a run at a time, so a long range never holds the bench. */
	readRun: (records: RecordsReader, run: RunFactsOfRecords): void => {
		readRunCalls(records, run, usageOfCall);
	},
	readAhead,
};
