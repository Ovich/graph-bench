// Where a question's score stands and where more cases would likely put it: a thin line over its scale, no change in
// the middle, an arrowhead where the line runs past an end; the noise band as its two marks. In the results it is
// pointed at, reached by Tab or pressed, and its tooltip has its numbers; in the list of versions (version-chart) it stands alone.
import {
	type CaseSummary,
	type CriterionVerdict,
	hasResult,
	type OverviewVerdict,
} from "@graph-bench/contracts";
import type { CSSProperties } from "react";
import { Explained } from "../lib/explained";
import { identifierOf } from "./criterion-name";
import { GradePlot } from "./grade-plot";
import { IntervalTip } from "./interval-tips";
import {
	figureOf,
	gradesOf,
	intervalWordsOf,
	placesOf,
	resultOf,
	spreadPlacesOf,
} from "./verdict-figures";
import "./interval-graph.css";

type Verdict = CriterionVerdict | OverviewVerdict;

/** `cut-low cut-high`: the scale's ends it reaches. */
const endsOf = (
	{ low, high }: { low: number; high: number },
	reaches: "cut" | "at",
): string | undefined =>
	[low <= 0 && `${reaches}-low`, high >= 100 && `${reaches}-high`]
		.filter(Boolean)
		.join(" ") || undefined;

/** The interval, stopped at the scale's end it runs past, and the score its own tick. */
const Bar = (props: {
	places: { value: number; low: number; high: number };
}) => {
	const { value, low, high } = props.places;
	return (
		<>
			<i
				className={endsOf(props.places, "cut")}
				style={{ left: `${low}%`, width: `${Math.max(high - low, 1)}%` }}
			/>
			<b style={{ "--at": `${value}%` } as CSSProperties} />
		</>
	);
};

/** Between its two marks, how far the original moves against itself: a result inside is what noise alone gives. */
const NoiseBand = ({ verdict }: { verdict: Verdict }) => {
	const places = spreadPlacesOf(verdict);
	return (
		places && (
			<s
				data-component="NoiseBand"
				className={endsOf(places, "at")}
				style={{
					left: `${places.low}%`,
					width: `${Math.max(places.high - places.low, 1)}%`,
				}}
			/>
		)
	);
};

/** The graph: its axis always, the noise band where there is one, the interval from the first case on; the band by
 * itself for the original, which has no result. */
export function IntervalPlot(props: {
	verdict: Verdict | undefined;
	isBandAlone?: boolean;
	/** The question a version is told by: larger. */
	isMain?: boolean;
}) {
	const { verdict } = props;
	const hasBar = verdict && !props.isBandAlone;
	const places = hasBar ? placesOf(verdict) : undefined;
	return (
		<span
			className={[
				"interval-graph",
				props.isMain && "deciding",
				places && verdict && resultOf(verdict).tone,
			]
				.filter(Boolean)
				.join(" ")}
			data-component="IntervalPlot"
		>
			{verdict && <NoiseBand verdict={verdict} />}
			{places && <Bar places={places} />}
		</span>
	);
}

/** A question's interval in the results: the graph alone, its numbers in its tooltip. */
export function IntervalCell(props: {
	verdict: CriterionVerdict;
	cases: readonly CaseSummary[];
	a: string;
	b: string;
	isMain: boolean;
	/** The cases behind it, brought into view. */
	onCases: () => void;
}) {
	const { verdict, a, b, isMain } = props;
	// an answer in and more to come says nothing yet: the axis alone; the original against itself has no result, only its band
	const isItself = a === b;
	const isBandAlone = isItself || !hasResult(verdict);
	const grades = hasResult(verdict) ? gradesOf(verdict) : undefined;
	const words = isBandAlone
		? ""
		: (grades?.interval ?? intervalWordsOf(verdict));
	return (
		<Explained
			className={`interval-cell${isMain ? " deciding" : ""}`}
			label={[
				`${identifierOf(verdict.reading)}:`,
				grades && isItself
					? `${grades.a} of 5`
					: words
						? `${grades ? `${grades.a} to ${grades.b} of 5` : figureOf(verdict)}, confidence interval ${words}`
						: "confidence interval",
			].join(" ")}
			says={<IntervalTip verdict={verdict} cases={props.cases} a={a} b={b} />}
			onPress={props.onCases}
		>
			{verdict.grader === "single" ? (
				<GradePlot
					places={grades?.places}
					tone={resultOf(verdict).tone}
					isAlone={isItself}
				/>
			) : (
				<IntervalPlot
					verdict={verdict}
					isBandAlone={isBandAlone}
					isMain={isMain}
				/>
			)}
		</Explained>
	);
}
