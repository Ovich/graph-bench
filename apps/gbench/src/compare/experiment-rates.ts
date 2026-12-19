// `gbench rates exp:<n>|'@exp' [--tag <t>]` (node-replay#D10: rates + paired Δ, research rec 1): each comparison of the
// experiment, criterion by criterion: the win rate or difference with its 95 % interval, then every case's paired delta,
// lowest first. `--tag` reads only that tag's cases.
import {
	type CriterionVerdict,
	casesText,
	EXIT,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { ComparisonRecord, Records } from "../records";
import type { ExperimentReads } from "./compare-verb";
import {
	comparisonState,
	judgesRead,
	pairsText,
	standingText,
} from "./comparison-state";

const pct = (share: number) => `${Math.round(share * 100)} %`;
const signed = (value: number) => `${value > 0 ? "+" : ""}${value.toFixed(2)}`;
const bound = (value: number) => (Number.isFinite(value) ? signed(value) : "?");

/** `clear: v2 wins 83 % [44 %, 97 %] · no clear difference · 6 cases` or `facts: v2 − original +0.80 [+0.10, +1.50] · better · 6 cases`. */
function rateLine(b: string, a: string, verdict: CriterionVerdict): string {
	const { winRate, difference } = verdict;
	if (verdict.identical !== undefined)
		return `  ${verdict.reading} (${verdict.grader}): ${verdict.identical} pairs identical · tied`;
	const figure = winRate
		? `${b} wins ${pct(winRate.value)} [${pct(winRate.low)}, ${pct(winRate.high)}]`
		: difference
			? `${b} − ${a} ${signed(difference.value)} [${bound(difference.low)}, ${bound(difference.high)}]`
			: "not judged yet";
	return `  ${verdict.reading} (${verdict.grader}): ${figure} · ${standingText(verdict)} · ${casesText(verdict.cases, verdict.n, verdict.countedBy)}`;
}

/** The comparison read on one tag's cases only. */
const onTag = (
	records: Records,
	record: ComparisonRecord,
	tag: string | undefined,
): ComparisonRecord =>
	tag
		? {
				...record,
				setup: {
					...record.setup,
					pairs: record.setup.pairs.filter(
						(pair) => records.cases.get(pair.case)?.tag === tag,
					),
				},
			}
		: record;

export function experimentRatesAnswer(
	context: VerbContext<Records>,
	request: VerbRequest,
	experiments: ExperimentReads,
): VerbAnswer {
	const [address] = request.args;
	const n =
		address === "@exp"
			? experiments.judged(context.records)?.n
			: Number(/^exp:(\d+)$/.exec(address ?? "")?.[1]);
	const tag =
		typeof request.flags.tag === "string" ? request.flags.tag : undefined;
	const comparisons = n
		? context.records.comparisons.of(n).filter(({ setup }) => !setup.selfCheck)
		: [];
	if (!n || !comparisons.length)
		return refused(
			context,
			"rates",
			`${n ? `exp:${n}` : address} has no comparison to rate`,
			[gbenchLine("compare", "original", "v2")],
		);
	const rated = comparisons.map((record) => {
		judgesRead(context.records, record);
		return comparisonState(
			context.records,
			onTag(context.records, record, tag),
		);
	});
	const lines = rated.flatMap((state) => [
		`${state.address} · ${state.a} vs ${state.b}${tag ? ` · cases tagged ${tag}` : ""} · ${pairsText(state)}${state.olderRules ? ` · drawn under older rules: ${state.olderRules}` : ""}`,
		...state.verdicts.flatMap((verdict) => [
			rateLine(state.b, state.a, verdict),
			...(verdict.deltas.length
				? [
						`    paired Δ, lowest first: ${verdict.deltas.map((each) => `${each.case} ${signed(each.delta)}`).join(", ")}`,
					]
				: []),
		]),
	]);
	return answerOf(
		context,
		"rates",
		lines.join("\n"),
		rated.map((state) => gbenchLine("show", state.address)).slice(-1),
		EXIT.done,
		{ comparisons: rated },
	);
}
