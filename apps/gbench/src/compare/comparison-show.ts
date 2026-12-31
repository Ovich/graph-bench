// `gbench show compare:<n>[/<pair>]` (node-replay §3 compare): a comparison's verdicts per criterion, each with its 95 %
// interval and per-case paired deltas, its judges' files; or one pair with every answer on it.

import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";
import { judgesRead } from "./judges-read";
import { judgesOf } from "./reading/calibration";
import {
	comparisonLines,
	comparisonState,
	pairAddressesOf,
	pairLines,
} from "./reading/comparison-state";

/** `compare:3`, `compare:3/p2`; a part after them names nothing (V1-52). */
const ADDRESS = /^compare:(\d+)(?:\/([^/]+)(?:\/(.*))?)?$/;

export const isComparisonAddress = (address: string | undefined): boolean =>
	ADDRESS.test(address ?? "");

export function showComparisonAnswer(
	context: VerbContext<Records>,
	address: string,
): VerbAnswer {
	const [, n, pairId, beyond] = ADDRESS.exec(address) ?? [];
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
			state.pairs ? [gbenchLine("show", `${state.address}/p1`)] : [],
			EXIT.done,
			{ comparison: state },
		);
	const pair = record.setup.pairs.find((each) => each.id === pairId);
	const lines = pairLines(context.records, record, pairId);
	if (!pair || !lines)
		return refused(
			context,
			"show",
			`${state.address} compares no two replays named ${pairId}`,
			[gbenchLine("show", state.address)],
		);
	if (beyond)
		return refused(
			context,
			"show",
			`${state.address}/${pairId} has no "${beyond}": nothing comes after the two replays`,
			[gbenchLine("show", `${state.address}/${pairId}`)],
		);
	return answerOf(
		context,
		"show",
		lines.join("\n"),
		[gbenchLine("show", state.address)],
		EXIT.done,
		// V8-3: its two replays by the addresses its line prints, each read back by show
		{ pair: { ...pair, ...pairAddressesOf(context.records, record, pair) } },
	);
}
