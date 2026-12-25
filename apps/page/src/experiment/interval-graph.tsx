// Where a question's score stands and where more cases would likely put it: a thin line over its scale, no change in
// the middle, an arrowhead where the line runs past an end; the noise band as its two marks. In the results each end of the
// interval has its number over it, and it is pointed at, reached by Tab or pressed; in a list of versions it stands alone.
import {
	type CaseSummary,
	type CriterionVerdict,
	hasResult,
	type OverviewVerdict,
} from "@graph-bench/contracts";
import type { CSSProperties } from "react";
import { Explained } from "../lib/explained";
import { identifierOf } from "./criterion-name";
import { IntervalTip } from "./interval-tips";
import {
	figureOf,
	intervalEndsOf,
	intervalWordsOf,
	placesOf,
	resultOf,
	spreadPlacesOf,
	toldOf,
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

/** The interval's two numbers, each over its own end of the line, growing away from the other: never one on the other. */
const Ends = (props: {
	verdict: Verdict;
	places: { low: number; high: number };
}) => {
	const [low, high] = intervalEndsOf(props.verdict);
	return (
		<>
			<span
				className="interval-end low"
				style={{ "--at": `${props.places.low}%` } as CSSProperties}
			>
				{low}
			</span>
			<span
				className="interval-end high"
				style={{ "--at": `${props.places.high}%` } as CSSProperties}
			>
				{high}
			</span>
		</>
	);
};

/** The graph: its axis always, the noise band where there is one, the interval from the first case on; the band by
 * itself for the original, which has no result. */
export function IntervalPlot(props: {
	verdict: Verdict | undefined;
	isBandAlone?: boolean;
	/** The interval's numbers over its ends. */
	hasEnds?: boolean;
	/** The question a version is told by: larger. */
	isMain?: boolean;
	/** What it says in a tooltip, where nothing around it does. */
	title?: string | undefined;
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
			title={places && props.title}
			data-component="IntervalPlot"
		>
			{verdict && <NoiseBand verdict={verdict} />}
			{places && <Bar places={places} />}
			{places && verdict && props.hasEnds && (
				<Ends verdict={verdict} places={places} />
			)}
		</span>
	);
}

/** The graph in a row that opens something else: what it says in its tooltip. */
export const ListedInterval = (props: {
	verdict: OverviewVerdict | undefined;
	isBandAlone?: boolean;
}) => (
	<IntervalPlot {...props} title={props.verdict && toldOf(props.verdict)} />
);

/** A question's interval in the results: the graph, its numbers over it. */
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
	const isBandAlone = a === b || !hasResult(verdict);
	const words = isBandAlone ? "" : intervalWordsOf(verdict);
	return (
		<Explained
			className={`interval-cell${isMain ? " deciding" : ""}`}
			label={[
				`${identifierOf(verdict.reading)}:`,
				words
					? `${figureOf(verdict)}, confidence interval ${words}`
					: "confidence interval",
			].join(" ")}
			says={<IntervalTip verdict={verdict} cases={props.cases} a={a} b={b} />}
			onPress={props.onCases}
		>
			<IntervalPlot
				verdict={verdict}
				isBandAlone={isBandAlone}
				hasEnds
				isMain={isMain}
			/>
		</Explained>
	);
}
