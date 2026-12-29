// What the interval's column says of itself: its head, how the graph is read; each of its cells, the result it draws, the
// noise band beside it, why it reads so and the cases behind it.
import {
	type CaseSummary,
	type CriterionVerdict,
	casesByWay,
	casesText,
	isNearNone,
	SAME_BAND,
	scoreSpanWordsOf,
} from "@graph-bench/contracts";
import { Explained } from "../lib/explained";
import { FactsTip } from "../lib/facts-tip";
import { identifierOf } from "./criterion-name";
import {
	figureOf,
	gradeSpanWordsOf,
	gradesOf,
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

/** Between the two marks. */
const BAND_TOLD =
	"how far the original moves against itself, by chance alone. It decides nothing";

/** Why the original has none where its cases count as one. */
const ONE_CASE_TOLD =
	"None: it takes two cases or more, each of its own thread and input.";

/** The noise band named in a sentence, explained where it is met first. */
export const NoiseBandWord = () => (
	<Explained
		says={
			<FactsTip
				component="NoiseBandTip"
				title="Noise band"
				facts={[{ name: "[ ]", says: `Between the two marks: ${BAND_TOLD}.` }]}
			/>
		}
	>
		noise band
	</Explained>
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
							name: "the tick",
							says: (
								<>
									the score, the average of the cases
									<small>
										Between two outputs, each pick counts +100 better, 0 tie,
										−100 worse; a case is the average of its picks.
									</small>
								</>
							),
						},
						{
							name: "the line",
							says: (
								<>
									where more cases would likely put the score; an arrowhead
									where it runs past the end
									<small>
										A Student's t interval: longer when the cases differ,
										shorter with more of them.
									</small>
								</>
							),
						},
						{
							name: "[ ]",
							says: `the noise band. Between the two marks: ${BAND_TOLD}`,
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
	const none = verdict.grader === "single" ? "the original's grade" : "0";
	if (word === "better")
		return `Better: the interval's low end is above ${none}.`;
	if (word === "worse")
		return `Worse: the interval's high end is under ${none}.`;
	if (word === "same")
		return isNearNone(verdict)
			? `Same: the interval stays within ${SAME_BAND} of no change.`
			: "Same: no replay went better or worse.";
	return low <= 50 && high >= 50
		? `Can't tell: the interval reaches across ${none}.`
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
	/** The original against itself: its band is all there is to say, or why there is none. */
	const isItself = a === b;
	const grades = gradesOf(verdict);
	const interval = grades?.interval ?? intervalWordsOf(verdict);
	const word = grades?.word ?? resultOf(verdict).word;
	const went = isItself ? undefined : wentTold(verdict, cases);
	const result = interval ? (
		<>
			<strong>
				{grades
					? `${grades.a} → ${grades.b} of 5, ${grades.change}`
					: figureOf(verdict)}
			</strong>{" "}
			{word}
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
					{`${b} against ${isItself ? "itself" : a === "original" ? "the original" : a}`}
				</>
			}
			facts={[
				...(!isItself
					? [{ name: "result", says: result }]
					: grades
						? [{ name: "grade", says: `${grades.a} of 5 on average` }]
						: []),
				...(interval && !isItself
					? [
							{
								name: "confidence interval",
								says: (
									<>
										<strong>{interval}</strong>
										{(verdict.winRate ?? verdict.difference)?.isNarrowest && (
											<small>
												The narrowest that {casesText(verdict.cases, verdict.n)}{" "}
												allow, not measured: they differed less than this. More
												cases narrow it.
											</small>
										)}
									</>
								),
							},
						]
					: []),
				...(spread
					? [
							{
								name: "[ ] noise band",
								says: (
									<>
										<strong>
											{grades
												? `${gradeSpanWordsOf(spread)} of a grade`
												: scoreSpanWordsOf(verdict, spread)}
										</strong>
										<small>
											Between the two marks: how far the original moves against
											itself on these cases, by chance alone.
										</small>
									</>
								),
							},
						]
					: []),
				...(isItself && !spread && verdict.n === 1
					? [{ name: "[ ] noise band", says: ONE_CASE_TOLD }]
					: []),
				...(isItself && (spread || verdict.n === 1)
					? []
					: [{ name: "reads", says: readsAs(verdict) }]),
				...(went ? [{ name: "cases", says: went }] : []),
			]}
		/>
	);
}
