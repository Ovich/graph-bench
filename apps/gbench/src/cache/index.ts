// cache (cost-cache plan §3 cache): each call's outcome, cause and the rules it breaks, found after the fact from
// every call of the project still inside a prefix's lifetime (D14–D17). Imports neither runs/, discovery/ nor
// instance/; prices through cost/. Nothing stored (D19).
import type { CacheRun, VerbAnswer } from "@graph-bench/contracts";
import type { RunFacts } from "../calls";
import {
	Cost,
	type CostContext,
	callCostText,
	dollarsByKindText,
	usageOfCall,
} from "../cost";
import type { RunRow } from "../records";
import { cacheLensOf } from "./cache-lens";
import { cacheRunOf } from "./cache-reading";
import { callsAroundIn } from "./calls-index";
import { projectCallsOf, readAheadProjectCalls } from "./project-calls";

function ofRun(
	context: CostContext,
	run: RunRow,
	options: { node?: string } = {},
): CacheRun {
	return cacheRunOf(
		run,
		// G-2: the calls near the run, never every run's
		callsAroundIn(projectCallsOf(context.records, usageOfCall, run)),
		Cost.pricer(context),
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
function facts(context: CostContext, run: RunRow): RunFacts {
	return new Map(
		ofRun(context, run).calls.map((call) => [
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

export const Cache = { ofRun, show, facts, readAhead };
