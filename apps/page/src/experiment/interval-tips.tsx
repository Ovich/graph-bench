// What the interval's column says of itself: its head, how the graph is read; each of its cells, the result it draws, the
// noise band beside it, why it reads so and the cases behind it.
import {
	type CaseSummary,
	type CriterionVerdict,
	casesByWay,
	SAME_BAND,
	scoreSpanWordsOf,
} from "@graph-bench/contracts";
import { Explained } from "../lib/explained";
import { FactsTip } from "../lib/facts-tip";
import { identifierOf } from "./criterion-name";
import {
	figureOf,
	intervalWordsOf,
	placesOf,
	resultOf,
} from "./verdict-figures";

/** The column's head: how its graph is read. */
export const IntervalHead = () => (
	<Explained
		says={
			<FactsTip
				component="IntervalHeadTip"
				title="Confidence interval"
				facts={[
					{
						name: "the line",
						says: "where more conversations would likely put the result; an arrowhead where it runs past the end",
					},
					{ name: "the tick", says: "the score, the result itself" },
					{
						name: "the two marks",
						says: "the noise band. Between the two marks: how far the original moves against itself",
					},
					{
						name: "no line",
						says: "fewer than 6 conversations judged: too few to tell yet",
					},
				]}
				foot="Scale: −100 every pair worse · 0 no change · +100 every pair better."
			/>
		}
	>
		Confidence interval
	</Explained>
);

/** Why the word is the one it is, true to the record: from the interval, or from the count where that decided. */
export function readsAs(verdict: CriterionVerdict): string {
	const { moved, n, cases, needed, noVerdict, replays, standing } = verdict;
	if (noVerdict) return `Not judged: ${noVerdict}.`;
	if (standing === "not judged yet") return "Not judged yet.";
	if (replays)
		return `Fewer than ${needed} conversations judged: how many replays went better and worse.`;
	if (standing === "tied")
		return "Same: the outputs were identical on every pair.";
	const { low = 0, high = 100 } = placesOf(verdict) ?? {};
	const unit = n === cases ? "cases" : "conversations";
	const { word } = resultOf(verdict);
	if (word === "better") return "Better: the interval's low end is above 0.";
	if (word === "worse")
		return high < 50
			? "Worse: the interval's high end is under 0."
			: `Worse: ${moved.down} ${unit} got worse and ${moved.up} better, too many to be chance.`;
	if (word === "no loss seen")
		return `No loss seen: none of the ${n} ${unit} got worse.`;
	if (word === "same")
		return `Same: the interval stays within ${SAME_BAND} of no change.`;
	return low <= 50 && high >= 50
		? "Can't tell: the interval reaches across 0."
		: `Can't tell: a result needs ${needed} conversations.`;
}

/** `1 worse · 0 same · 7 better, of 8`; a yes or no question's by what its answer turned to. */
function wentTold(
	{ grader, reading, replays }: CriterionVerdict,
	cases: readonly CaseSummary[],
): string | undefined {
	const by = casesByWay(cases, reading);
	const { better, same, worse } = replays ?? {
		better: by.better.length,
		same: by.same.length,
		worse: by.worse.length,
	};
	const all = better + same + worse;
	if (!all) return undefined;
	const [down, level, up] =
		grader === "yes or no" && !replays
			? ["turned no", "unchanged", "turned yes"]
			: ["worse", "same", "better"];
	return `${worse} ${down} · ${same} ${level} · ${better} ${up}, of ${all}`;
}

/** One question's, on the cases that count. */
export function IntervalTip(props: {
	verdict: CriterionVerdict;
	cases: readonly CaseSummary[];
	a: string;
	b: string;
}) {
	const { verdict, cases, a, b } = props;
	const { spread, replays } = verdict;
	const isItself = a === b;
	const interval = intervalWordsOf(verdict);
	const { word } = resultOf(verdict);
	const went = isItself ? undefined : wentTold(verdict, cases);
	const result =
		interval && !replays ? (
			<>
				<strong>{figureOf(verdict)}</strong> ({interval})
			</>
		) : (
			word
		);
	return (
		<FactsTip
			component="IntervalTip"
			title={
				<>
					<code>{identifierOf(verdict.reading)}</code> ·{" "}
					{isItself
						? "the original against itself"
						: `${b} against ${a === "original" ? "the original" : a}`}
				</>
			}
			facts={[
				...(isItself ? [] : [{ name: "result", says: result }]),
				...(spread
					? [
							{
								name: "noise band",
								says: (
									<>
										<strong>{scoreSpanWordsOf(verdict, spread)}</strong>
										<small>
											Between the two marks: how far the original moves against
											itself on these conversations.
										</small>
									</>
								),
							},
						]
					: []),
				...(isItself ? [] : [{ name: "reads", says: readsAs(verdict) }]),
				...(went ? [{ name: replays ? "replays" : "cases", says: went }] : []),
			]}
			{...(isItself && !spread
				? {
						foot: `Fewer than ${verdict.needed} conversations judged: too few for a noise band.`,
					}
				: {})}
		/>
	);
}
