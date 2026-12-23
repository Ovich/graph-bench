// A question's Confidence interval as a small graph on −100…+100 (sequential-testing §4.1 item 3, #D12): a --line2 axis, a
// --faint tick at no change, the interval a thin line with the score its tick, an arrowhead where it runs past an end, never
// drawn past the axis; the noise band (the original against itself, #D13) its two delimiters only, filled while the tip of
// the mark it stands in shows. Too few judged: the axis and the delimiters alone, no line, no tick.
import {
	type CaseInterval,
	type CriterionGrader,
	valueReachOf,
} from "@graph-bench/contracts";
import type { ResultTone } from "./verdict-figures";
import "./noise-band.css";

/** What the graph is drawn from: a verdict's, or a list's main question's (`MainResult`). */
export interface BandSource {
	grader?: CriterionGrader;
	winRate?: CaseInterval;
	difference?: CaseInterval;
	/** The noise band: the original against itself, in the interval's own unit. */
	spread?: { low: number; high: number };
}

const SCALE = 100;

/** A value on −100…+100 as `scoreOf` gives it, but never held at an end: past it, the graph draws an arrowhead. */
function unheldScoreOf(
	{ grader = "pairwise", winRate }: BandSource,
	value: number,
): number {
	return (winRate ? 2 * value - 1 : value / valueReachOf(grader)) * SCALE;
}

/** Where on the graph, in percent of its width, a score stands: held at the ends. */
const placeOf = (score: number): number =>
	(Math.max(-SCALE, Math.min(SCALE, score)) + SCALE) / 2;

export interface BandPlaces {
	/** The interval and its score, in percent of the width; past an end, which. */
	line?: {
		low: number;
		high: number;
		score: number;
		pastLow: boolean;
		pastHigh: boolean;
	};
	band?: { low: number; high: number };
}

/** The graph's marks, in percent of its width: the interval while it is finite, the noise band once measured. */
export function bandPlacesOf(source: BandSource): BandPlaces {
	const interval = source.winRate ?? source.difference;
	const scored = (value: number) => unheldScoreOf(source, value);
	const isDrawn =
		interval &&
		[interval.value, interval.low, interval.high].every(Number.isFinite);
	const { spread } = source;
	return {
		...(isDrawn && {
			line: {
				low: placeOf(scored(interval.low)),
				high: placeOf(scored(interval.high)),
				score: placeOf(scored(interval.value)),
				pastLow: scored(interval.low) < -SCALE,
				pastHigh: scored(interval.high) > SCALE,
			},
		}),
		...(spread &&
			Number.isFinite(spread.low) &&
			Number.isFinite(spread.high) && {
				band: {
					low: placeOf(scored(spread.low)),
					high: placeOf(scored(spread.high)),
				},
			}),
	};
}

export function NoiseBand(props: {
	source: BandSource;
	/** The result's tone, the one word's (resultOf, outcomeResultOf): the line and tick in it. */
	tone: ResultTone;
	/** The main question's row: a thicker line, a larger arrowhead. */
	isMain?: boolean;
	/** Fewer judged than a result needs: no line and no tick. */
	isTooFew?: boolean;
}) {
	const { line, band } = bandPlacesOf(props.source);
	const isLined = line && !props.isTooFew;
	return (
		<span
			className={`noise-band ${props.tone}${props.isMain ? " main" : ""}`}
			data-component="NoiseBand"
			aria-hidden="true"
		>
			<i className="noise-band-axis" />
			{band && (
				<i
					className="noise-band-marks"
					style={{ left: `${band.low}%`, width: `${band.high - band.low}%` }}
				/>
			)}
			<i className="noise-band-zero" />
			{isLined && (
				<>
					<i
						className={`noise-band-line${line.pastLow ? " past-low" : ""}${line.pastHigh ? " past-high" : ""}`}
						style={{ left: `${line.low}%`, width: `${line.high - line.low}%` }}
					/>
					<b className="noise-band-score" style={{ left: `${line.score}%` }} />
				</>
			)}
		</span>
	);
}
