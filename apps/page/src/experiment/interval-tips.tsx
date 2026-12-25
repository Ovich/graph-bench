// What the interval's column says of itself: its head, how the graph is read; each of its cells, the result it draws, the
// noise band beside it, why it reads so and the cases behind it.
import {
	type CaseSummary,
	type CriterionVerdict,
	casesByWay,
	isNearNone,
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

/** What a column's head says after its name, in the room of what it says at another moment. */
export const OnPart = (props: { room: string; children: string }) => (
	<>
		{" "}
		<span className="on-part xp-room" data-room={props.room}>
			{props.children}
		</span>
	</>
);

/** The column's head: how its graph is read, and `on 8 of 12 cases`, what it rests on; nothing yet, its room alone. */
export const IntervalHead = (props: { on?: string; room?: string }) => (
	<>
		<Explained
			says={
				<FactsTip
					component="IntervalHeadTip"
					title="Confidence interval"
					facts={[
						{
							name: "the line",
							says: "where more cases would likely put the result; an arrowhead where it runs past the end",
						},
						{ name: "the tick", says: "the score, the result itself" },
						{
							name: "[ ]",
							says: "the noise band. Between the two marks: how far the original moves against itself, by chance alone. It decides nothing",
						},
						{
							name: "no line",
							says: "nothing judged yet",
						},
					]}
					foot="Scale: −100 every replay worse · 0 no change · +100 every replay better."
				/>
			}
		>
			Confidence interval
		</Explained>
		{props.room && <OnPart room={props.room}>{props.on ?? ""}</OnPart>}
	</>
);

/** Why the word is the one it is, true to the record: from the interval, or from the replays where none moved. */
export function readsAs(verdict: CriterionVerdict): string {
	const { noVerdict, standing } = verdict;
	if (noVerdict) return `Not judged: ${noVerdict}.`;
	if (standing === "not judged yet") return "Not judged yet.";
	if (standing === "nothing to read") return "Nothing to read on any case.";
	if (standing === "tied")
		return "Same: the outputs were identical on every replay.";
	const { low = 0, high = 100 } = placesOf(verdict) ?? {};
	const { word } = resultOf(verdict);
	if (word === "better") return "Better: the interval's low end is above 0.";
	if (word === "worse") return "Worse: the interval's high end is under 0.";
	if (word === "same")
		return isNearNone(verdict)
			? `Same: the interval stays within ${SAME_BAND} of no change.`
			: "Same: no replay went better or worse.";
	return low <= 50 && high >= 50
		? "Can't tell: the interval reaches across 0."
		: "Can't tell: no more than chance would give.";
}

/** `1 worse · 0 same · 7 better, of 8`; a yes or no question's by what its answer turned to. */
function wentTold(
	{ grader, reading }: CriterionVerdict,
	cases: readonly CaseSummary[],
): string | undefined {
	const by = casesByWay(cases, reading);
	const [better, same, worse] = [
		by.better.length,
		by.same.length,
		by.worse.length,
	];
	const all = better + same + worse;
	if (!all) return undefined;
	const [down, level, up] =
		grader === "yes or no"
			? ["turned no", "unchanged", "turned yes"]
			: ["worse", "same", "better"];
	return `${worse} ${down} · ${same} ${level} · ${better} ${up}, of ${all}`;
}

/** One question's, on its cases. */
export function IntervalTip(props: {
	verdict: CriterionVerdict;
	cases: readonly CaseSummary[];
	a: string;
	b: string;
}) {
	const { verdict, cases, a, b } = props;
	const { spread } = verdict;
	const interval = intervalWordsOf(verdict);
	const { word } = resultOf(verdict);
	const went = wentTold(verdict, cases);
	const result = interval ? (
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
					{`${b} against ${a === "original" ? "the original" : a}`}
				</>
			}
			facts={[
				{ name: "result", says: result },
				...(spread
					? [
							{
								name: "[ ] noise band",
								says: (
									<>
										<strong>{scoreSpanWordsOf(verdict, spread)}</strong>
										<small>
											Between the two marks: how far the original moves against
											itself on these cases, by chance alone.
										</small>
									</>
								),
							},
						]
					: []),
				{ name: "reads", says: readsAs(verdict) },
				...(went ? [{ name: "cases", says: went }] : []),
			]}
		/>
	);
}
