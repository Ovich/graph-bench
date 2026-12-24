// Where a question's score stands and where more cases would likely put it: a bar over its scale, no difference in the
// middle. Pointed at or reached by Tab, the same graph larger with a dot a case, and how it is read: the one place of the
// page where a sentence stands. Pressed, the cases behind it.
import {
	type CaseSummary,
	type CriterionVerdict,
	casesByWay,
	type OverviewVerdict,
	scoreSpanWordsOf,
} from "@graph-bench/contracts";
import type { ReactNode } from "react";
import { Explained } from "../lib/explained";
import { identifierOf } from "./criterion-name";
import {
	figureOf,
	intervalWordsOf,
	placeOn,
	placesOf,
	resultOf,
	spreadPlacesOf,
	toldOf,
} from "./verdict-figures";
import "./interval-graph.css";

/** Dots over each other: this far apart, closer where the highest pile would not fit. */
const DOT_STEP = 8;
const PILE_HIGH = 80;

const Bar = (props: {
	places: { value: number; low: number; high: number };
}) => {
	const { value, low, high } = props.places;
	return (
		<>
			<i style={{ left: `${low}%`, width: `${Math.max(high - low, 1)}%` }} />
			<b style={{ left: `${value}%` }} />
		</>
	);
};

/** Between its two marks, how far the original moves against itself: a result inside is what noise alone gives. */
const NoiseBand = ({
	verdict,
}: {
	verdict: CriterionVerdict | OverviewVerdict;
}) => {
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

/** How the bar is read, true to the record: the result it says, and why where the bar alone would say otherwise. */
export function readingOf(verdict: CriterionVerdict): {
	said: string;
	word: string;
	tone: string;
} {
	const { moved, n, cases } = verdict;
	const { word, tone } = resultOf(verdict);
	const { low = 0, high = 100 } = placesOf(verdict) ?? {};
	const isTouching = low <= 50 && high >= 50;
	const unit = n === cases ? "cases" : "conversations";
	const said =
		word === "worse" && isTouching
			? `${moved.down} ${unit} got worse and ${moved.up} better, too many to be chance`
			: word === "no loss seen"
				? `None of the ${n} ${unit} got worse`
				: isTouching
					? "The interval includes no difference"
					: "The interval is clear of no difference";
	return { said, word, tone };
}

/** The graph larger: a dot a case where it stands, the score, the interval, whose each side is. */
export function IntervalTip(props: {
	verdict: CriterionVerdict;
	cases: readonly CaseSummary[];
	a: string;
	b: string;
}) {
	const { verdict, cases, a, b } = props;
	const places = placesOf(verdict);
	if (!places) return null;
	const piles = Map.groupBy(
		cases.flatMap((each) => {
			const found = each.deltas.find(
				({ reading }) => reading === verdict.reading,
			);
			return found
				? [
						{
							name: each.case,
							left: Math.round(placeOn(verdict, found.delta)),
						},
					]
				: [];
		}),
		({ left }) => left,
	);
	const highest = Math.max(
		1,
		...[...piles.values()].map(({ length }) => length),
	);
	const step = Math.min(DOT_STEP, PILE_HIGH / highest);
	const dots = [...piles.values()].flatMap((pile) =>
		pile.map((each, under) => ({ ...each, bottom: 14 + under * step })),
	);
	const { said, word, tone } = readingOf(verdict);
	const conversations = Object.values(casesByWay(cases, verdict.reading)).flat()
		.length;
	const average =
		conversations < dots.length
			? `the average of their ${conversations} conversations`
			: "their average";
	return (
		<div className={`interval-tip ${tone}`} data-component="IntervalTip">
			<div className="plot" aria-hidden="true">
				{dots.map(({ name, left, bottom }) => (
					<u key={name} style={{ left: `${left}%`, bottom }} />
				))}
				<NoiseBand verdict={verdict} />
				<Bar places={places} />
			</div>
			<div className="ends">
				<span>{a} better</span>
				<span>no difference</span>
				<span>{b} better</span>
			</div>
			<dl>
				<dt aria-hidden="true">
					<u />
				</dt>
				<dd>a case</dd>
				<dt aria-hidden="true">
					<b />
				</dt>
				<dd>
					score, {average}: {figureOf(verdict)}
				</dd>
				<dt aria-hidden="true">
					<i />
				</dt>
				<dd>
					confidence interval: {intervalWordsOf(verdict)}, where more cases
					would likely put it
				</dd>
				{verdict.spread && (
					<>
						<dt aria-hidden="true">
							<s />
						</dt>
						<dd>
							noise band: {scoreSpanWordsOf(verdict, verdict.spread)}, the
							original against itself
						</dd>
					</>
				)}
			</dl>
			<p>
				{said}: <span className="word">{word}</span>
			</p>
		</div>
	);
}

/** The graph alone, in a row that opens something else: its axis always; the noise band by itself for the original, which
 * has no result. */
export function IntervalPlot(props: {
	verdict: CriterionVerdict | OverviewVerdict | undefined;
	isBandAlone?: boolean;
}) {
	const { verdict } = props;
	const hasBar = verdict && !props.isBandAlone && !verdict.replays;
	const places = hasBar ? placesOf(verdict) : undefined;
	return (
		<span
			className={`interval-graph interval-plot ${places && verdict ? resultOf(verdict).tone : ""}`}
			title={places && verdict ? toldOf(verdict) : undefined}
			data-component="IntervalPlot"
		>
			{verdict && <NoiseBand verdict={verdict} />}
			{places && <Bar places={places} />}
		</span>
	);
}

export function IntervalGraph(props: {
	verdict: CriterionVerdict;
	says: ReactNode;
	onCases: () => void;
}) {
	const places = placesOf(props.verdict);
	if (!places) return null;
	return (
		<Explained
			className={`interval-graph ${resultOf(props.verdict).tone}`}
			label={`${identifierOf(props.verdict.reading)}: ${figureOf(props.verdict)}, confidence interval ${intervalWordsOf(props.verdict)}`}
			says={props.says}
			onPress={props.onCases}
		>
			<NoiseBand verdict={props.verdict} />
			<Bar places={places} />
		</Explained>
	);
}
