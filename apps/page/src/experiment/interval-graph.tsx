// Where a question's score stands and where more conversations would likely put it: a thin line over its scale, no change in
// the middle, an arrowhead where the line runs past an end; the noise band as its two marks. In the results its words stand
// beside it and it is pointed at, reached by Tab or pressed; in a list of versions it stands alone.
import {
	type CaseSummary,
	type CriterionVerdict,
	hasResult,
	type OverviewVerdict,
} from "@graph-bench/contracts";
import { Explained } from "../lib/explained";
import { identifierOf } from "./criterion-name";
import { IntervalTip } from "./interval-tips";
import {
	figureOf,
	intervalWordsOf,
	placesOf,
	resultOf,
	spreadPlacesOf,
	toldOf,
} from "./verdict-figures";
import "./interval-graph.css";

type Verdict = CriterionVerdict | OverviewVerdict;

/** The interval, stopped at the scale's end it runs past, and the score its own tick. */
const Bar = (props: {
	places: { value: number; low: number; high: number };
}) => {
	const { value, low, high } = props.places;
	return (
		<>
			<i
				className={
					[low <= 0 && "cut-low", high >= 100 && "cut-high"]
						.filter(Boolean)
						.join(" ") || undefined
				}
				style={{ left: `${low}%`, width: `${Math.max(high - low, 1)}%` }}
			/>
			<b style={{ left: `${value}%` }} />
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
				style={{
					left: `${places.low}%`,
					width: `${Math.max(places.high - places.low, 1)}%`,
				}}
			/>
		)
	);
};

/** The graph: its axis always, the noise band where there is one, the interval from the sixth conversation on; the band by
 * itself for the original, which has no result. */
export function IntervalPlot(props: {
	verdict: Verdict | undefined;
	isBandAlone?: boolean;
	/** The question a version is told by: larger. */
	isMain?: boolean;
	/** What it says in a tooltip, where nothing around it does. */
	title?: string | undefined;
}) {
	const { verdict } = props;
	const hasBar = verdict && !props.isBandAlone && !verdict.replays;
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

/** Its cell holds room for the widest interval before any is there: nothing beside it moves. */
const WIDEST_INTERVAL = "−100 to +100";

/** `1 of 1`: the conversations judged of those it is read on, the picked cases' until one of the others is judged. */
function judgedWordsOf(
	{ n, picked }: CriterionVerdict,
	cases: readonly CaseSummary[],
	conversations: number,
): string {
	if (n || !picked?.deltas.length) return `${n} of ${conversations}`;
	const countIn = (its: readonly CaseSummary[]) =>
		new Set(its.map((each) => each.conversation ?? each.case)).size;
	const judged = new Set(picked.deltas.map((each) => each.case));
	return `${countIn(cases.filter((each) => judged.has(each.case)))} of ${countIn(cases.filter((each) => each.picked))}`;
}

/** A question's interval in the results: its words, then the graph; under six conversations how many are judged. */
export function IntervalCell(props: {
	verdict: CriterionVerdict;
	/** The conversations judged or still to be. */
	conversations: number;
	cases: readonly CaseSummary[];
	/** The picked ones too. */
	allCases: readonly CaseSummary[];
	a: string;
	b: string;
	isMain: boolean;
	/** The cases behind it, brought into view. */
	onCases: () => void;
}) {
	const { verdict, a, b, isMain } = props;
	const isItself = a === b;
	// an answer in and more to come says nothing yet: the axis alone
	const isBandAlone = isItself || !hasResult(verdict);
	const words = isBandAlone || verdict.replays ? "" : intervalWordsOf(verdict);
	// with nothing judged fewer than six are, however many will be
	const isFew =
		isMain &&
		!isItself &&
		(verdict.replays !== undefined || verdict.standing === "not judged yet");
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
			{isFew ? (
				<span className="too-few">
					too few <span>conversations </span>·{" "}
					{judgedWordsOf(verdict, props.allCases, props.conversations)} judged
				</span>
			) : (
				<>
					<span className="interval-words" data-room={WIDEST_INTERVAL}>
						{words}
					</span>
					<IntervalPlot
						verdict={verdict}
						isBandAlone={isBandAlone}
						isMain={isMain}
					/>
				</>
			)}
		</Explained>
	);
}
