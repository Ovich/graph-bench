// The chart down the list of versions: one criterion at a time, chosen over it, every version on the same scale. A version's
// dot is its result and its line where more cases would likely put it; the original's grey is how far it moves against itself.
// A graded criterion has the scale it is graded on, 1 to 5. Every criterion's result stands beside a version as a small mark.
import type {
	OverviewExperiment,
	OverviewVerdict,
	RubricCriterion,
} from "@graph-bench/contracts";
import { Explained } from "../lib/explained";
import { FactsTip } from "../lib/facts-tip";
import { identifierOf } from "./criterion-name";
import { GradePlot, GradeScale } from "./grade-plot";
import { IntervalPlot } from "./interval-graph";
import { decidingOf, groupsOf } from "./questions";
import { gradesOf, resultOf, toldOf } from "./verdict-figures";
import "./version-chart.css";

/** Its judges have said something of it. */
export const isAnswered = (
	verdict: OverviewVerdict | undefined,
): verdict is OverviewVerdict =>
	verdict !== undefined && verdict.standing !== "not judged yet";

/** The rubric's criteria as its table numbers them. */
export const criteriaOf = ({
	questions,
	step = "",
	final,
}: OverviewExperiment): RubricCriterion[] =>
	groupsOf(questions, { workOn: step, ...(final ? { final } : {}) }).flatMap(
		({ rows }) => rows,
	);

/** The one the chart shows: as chosen, else the one that decides, the rubric's first to improve wherever the table has it. */
export const chartedOf = (
	{ questions }: Pick<OverviewExperiment, "questions">,
	chosen?: string,
): RubricCriterion | undefined =>
	questions.find(({ name }) => name === chosen) ??
	decidingOf(questions) ??
	questions[0];

const HOW_READ = (
	<FactsTip
		component="VersionChartTip"
		title="How the chart is read"
		facts={[
			{ name: "the dot", says: "the version's result" },
			{
				name: "the line",
				says: "the confidence interval: where more cases would likely put the result; an arrowhead where it runs past the end",
			},
			{
				name: "right of the middle",
				says: "better, once the whole line is; left of it, worse",
			},
			{ name: "over the middle", says: "can't tell yet" },
			{
				name: "grey",
				says: "the noise band: how far the original moves against itself, by chance alone. It decides nothing",
			},
		]}
	/>
);

/** Over the chart: the criterion it shows, any other to choose, and its scale. */
export const ChartHead = (props: {
	criteria: readonly RubricCriterion[];
	charted: RubricCriterion | undefined;
	onChart: (name: string) => void;
}) => (
	<span className="version-axis">
		{props.charted && (
			<select
				aria-label="Criterion the chart shows"
				title={identifierOf(props.charted.name)}
				value={props.charted.name}
				onChange={(event) => props.onChart(event.target.value)}
			>
				{props.criteria.map(({ name }, at) => (
					<option key={name} value={name}>
						{at + 1} {identifierOf(name)}
					</option>
				))}
			</select>
		)}
		{props.charted?.grader === "single" ? (
			<GradeScale />
		) : (
			<Explained className="chart-scale" says={HOW_READ}>
				<span>worse</span> <span>same</span> <span>better</span>
			</Explained>
		)}
	</span>
);

/** `3.4 of 5. Between the two marks: how far the original moves against itself, by chance alone`. */
function originalTold(itself: OverviewVerdict | undefined): string {
	const grades = itself && gradesOf(itself);
	const moves = "ow far the original moves against itself, by chance alone";
	if (!grades) return `H${moves}`;
	return `${grades.a} of 5${itself.spread ? `. Between the two marks: h${moves}` : ""}`;
}

/** The original's own: how far it moves against itself, with its grade where it is graded. */
function OriginalOnChart({ itself }: { itself: OverviewVerdict | undefined }) {
	if (itself?.grader === "single")
		return <GradePlot places={gradesOf(itself)?.places} tone="plain" isAlone />;
	return (
		<>
			<IntervalPlot verdict={itself} isBandAlone />
			{itself?.spread && <small>by chance</small>}
		</>
	);
}

const withoutBand = ({ spread: _, ...verdict }: OverviewVerdict) => verdict;

/** A version's row of the chart; the scale alone before it has a result on the criterion shown. */
export function OnChart(props: {
	charted: RubricCriterion | undefined;
	verdict: OverviewVerdict | undefined;
	/** The original has no result: what it says against itself. */
	isOriginal: boolean;
}) {
	const { verdict } = props;
	const held = isAnswered(verdict) ? verdict : undefined;
	return (
		<span
			className="version-chart"
			title={props.isOriginal ? originalTold(verdict) : held && toldOf(held)}
		>
			{props.isOriginal ? (
				<OriginalOnChart itself={verdict} />
			) : props.charted?.grader === "single" ? (
				<GradePlot
					places={held && gradesOf(withoutBand(held))?.places}
					tone={held ? resultOf(held).tone : "plain"}
				/>
			) : (
				<IntervalPlot verdict={held && withoutBand(held)} />
			)}
		</span>
	);
}

/** Every criterion's result, a mark each in the rubric's order, the one charted underlined; those asked no more after them.
 * One it was never asked keeps its place, a dot: a place is the same criterion down the list. */
export function ResultMarks(props: {
	criteria: readonly RubricCriterion[];
	charted: RubricCriterion | undefined;
	verdicts: readonly OverviewVerdict[];
}) {
	const { criteria, verdicts } = props;
	if (verdicts.length < 2) return null;
	const inPlace = [
		...criteria.map(
			({ name }) => verdicts.find(({ reading }) => reading === name) ?? name,
		),
		...verdicts.filter(
			({ reading }) => !criteria.some(({ name }) => name === reading),
		),
	];
	return (
		<span className="result-marks">
			{inPlace.map((each) => {
				if (typeof each === "string")
					return (
						<span
							key={each}
							className="plain"
							title={`${identifierOf(each)}: not asked of it`}
						>
							·
						</span>
					);
				const { mark, tone } = resultOf(each);
				return (
					<span
						key={each.reading}
						className={`${tone}${each.reading === props.charted?.name ? " charted" : ""}`}
						title={`${toldOf(each)}${each.guardrail ? " It must not get worse." : ""}`}
					>
						{mark}
					</span>
				);
			})}
		</span>
	);
}
