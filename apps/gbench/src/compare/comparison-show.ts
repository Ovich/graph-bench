// `gbench show compare:<n>[/<pair>]` (node-replay §3 compare): a comparison's verdicts per criterion, each with its 95 %
// interval and per-case paired deltas, its judges' files; or one pair with every answer on it.
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";
import { judgesOf } from "./calibration";
import {
	comparisonLines,
	comparisonState,
	judgesRead,
	pairLines,
} from "./comparison-state";

/** `compare:3`, `compare:3/p2`. */
const ADDRESS = /^compare:(\d+)(?:\/(p\d+))?$/;

export const isComparisonAddress = (address: string | undefined): boolean =>
	ADDRESS.test(address ?? "");

export function showComparisonAnswer(
	context: VerbContext<Records>,
	address: string,
): VerbAnswer {
	const [, n, pairId] = ADDRESS.exec(address) ?? [];
	const record = context.records.comparisons.get(Number(n));
	if (!record)
		return refused(context, "show", `no comparison ${address}`, [
			"gbench show",
		]);
	judgesRead(context.records, record);
	const state = comparisonState(context.records, record);
	if (!pairId)
		return answerOf(
			context,
			"show",
			comparisonLines(state, judgesOf(context.records, record)).join("\n"),
			// its first pair: a wave's are named by their place in the round, so p1 may be one it has not drawn (#D27)
			record.setup.pairs[0]
				? [gbenchLine("show", `${state.address}/${record.setup.pairs[0].id}`)]
				: [],
			EXIT.done,
			{ comparison: state },
		);
	const lines = pairLines(context.records, record, pairId);
	if (!lines)
		return refused(context, "show", `${state.address} has no pair ${pairId}`, [
			gbenchLine("show", state.address),
		]);
	return answerOf(
		context,
		"show",
		lines.join("\n"),
		[gbenchLine("show", state.address)],
		EXIT.done,
		{ pair: record.setup.pairs.find((each) => each.id === pairId) },
	);
}
