// The Confidence interval, the screen's main element (sequential-testing §4.1 items 3-5, #D12, #D14): its words, room held
// for the widest, then its NoiseBand; a mark that explains itself in its NoiseTip, never a legend. The criteria table's
// column and both lists' chart column draw it alike, and read its one word where the Result reads it.
import {
	type CaseInterval,
	type CaseSummary,
	type CriterionGrader,
	type CriterionVerdict,
	casesByWay,
	type MainResult,
	type RoundStop,
	scoreSpanWordsOf,
	tooFewWordsOf,
	unitWordsOf,
} from "@graph-bench/contracts";
import type { ReactNode } from "react";
import { NoiseTip, type NoiseTipSays } from "../lib/noise-tip";
import { identifierOf } from "./criterion-name";
import { bandPlacesOf, NoiseBand } from "./noise-band";
import {
	figureOf,
	intervalWordsOf,
	isTooFewOf,
	outcomeResultOf,
	questionResultOf,
	type ResultTone,
} from "./verdict-figures";
import "./interval-graph.css";

/** The widest interval said: its cell holds room for it before any is there. */
const WIDEST_INTERVAL = "−100 to +100";

/** How the interval is read, true to the record: the result it says, and why where the line alone would say otherwise. */
export function readingOf(
	verdict: CriterionVerdict,
	stop?: RoundStop,
): {
	said: string;
	word: string;
	tone: string;
} {
	const { standing, moved, n } = verdict;
	const { word, tone } = questionResultOf(verdict, stop);
	const { line } = bandPlacesOf(verdict);
	const isTouching = !line || (line.low <= 50 && line.high >= 50);
	const unit = unitWordsOf(verdict);
	const said =
		standing === "too few cases" && tone === "plain"
			? (tooFewWordsOf(verdict) ?? "")
			: word === "worse" && isTouching
				? `${moved.down} ${unit} got worse and ${moved.up} better, too many to be chance`
				: word === "no loss seen"
					? `None of the ${n} ${unit} got worse`
					: isTouching
						? "The interval includes no difference"
						: "The interval is clear of no difference";
	return { said, word, tone };
}

const NOISE_BAND_TOLD =
	"Between the two marks: how far the original moves against itself (the original against itself, from its replays at the experiment's start). A result inside it could be noise.";

/** The column head's tip: what the line, the tick and the two marks are, and the scale; the head says its title alone. */
export const intervalHeadTipOf = (needed?: number): NoiseTipSays => ({
	title: "Confidence interval",
	rows: [
		[
			"the line",
			"where more conversations would likely put the result; an arrowhead where it runs past the end",
		],
		["the tick", "the score, the result itself"],
		[
			"the two marks",
			"the noise band. Between the two marks: how far the original moves against itself",
		],
		[
			"no line",
			`fewer conversations judged than a result needs${needed ? ` (${needed})` : ""}: too few to tell yet`,
		],
	],
	says: [
		"Better: the line clear of 0 and the tick outside the two marks. Worse: the mirror.",
	],
	how: "Scale: −100 every pair worse · 0 no change · +100 every pair better.",
});

export const IntervalHead = (props: { needed?: number }) => (
	<NoiseTip tip={intervalHeadTipOf(props.needed)}>Confidence interval</NoiseTip>
);

/** The question's scale in words, from one end to the other. */
function scaleWordsOf(
	{ grader, winRate }: { grader?: CriterionGrader; winRate?: CaseInterval },
	a: string,
	b: string,
): string {
	if (winRate)
		return `−100: ${a} picked on every pair · 0: no change · +100: ${b} picked on every pair`;
	return grader === "single"
		? `−100: ${b} graded 4 lower on every case · 0: no change · +100: ${b} graded 4 higher on every case`
		: "−100: every answer turned from yes to no · 0: no change · +100: every answer turned from no to yes";
}

/** A criterion's row tip: its result, its noise band, how it reads, its cases, its scale. */
export function criterionTipOf(
	verdict: CriterionVerdict,
	cases: readonly CaseSummary[],
	a: string,
	b: string,
	stop?: RoundStop,
): NoiseTipSays {
	const { said, word } = readingOf(verdict, stop);
	const { mark } = questionResultOf(verdict, stop);
	const went = casesByWay(cases, verdict.reading);
	const counted = went.worse.length + went.same.length + went.better.length;
	return {
		title: `${verdict.reading} · ${b} against ${a}`,
		rows: [
			[
				"result",
				isTooFewOf(verdict)
					? `can't tell · too few ${unitWordsOf({ ...verdict, n: 2 })}`
					: `${figureOf(verdict)} (${intervalWordsOf(verdict)})`,
			],
			[
				"noise band",
				verdict.spread
					? `${scoreSpanWordsOf(verdict, verdict.spread)}. ${NOISE_BAND_TOLD}`
					: "not measured",
			],
			["reads", `${mark} ${word}: ${said}`],
			[
				"cases",
				`${went.worse.length} worse · ${went.same.length} same · ${went.better.length} better, of ${counted} judged`,
			],
		],
		how: `How to read: ${scaleWordsOf(verdict, a, b)}.`,
	};
}

/** The interval's words then its graph; the words over the graph in a cell under 300 px. */
function IntervalWithWords(props: {
	words: string;
	graph: ReactNode;
	isMain?: boolean;
}) {
	return (
		<span className={`interval-cell${props.isMain ? " main" : ""}`}>
			<span className="interval-words" data-room={WIDEST_INTERVAL}>
				{props.words}
			</span>
			{props.graph}
		</span>
	);
}

/** A criterion's Confidence interval in the criteria table: too few judged, no line; the main question's words say so. */
export function CriterionInterval(props: {
	verdict: CriterionVerdict;
	/** The first question that is no guard: its row larger. */
	isMain: boolean;
	/** The conversations the comparison counts, for `3 of 7 judged`. */
	conversations: number;
	tip: NoiseTipSays;
	/** Pressed, the cases behind it, as before its tip came. */
	onCases: () => void;
	roundStop?: RoundStop | undefined;
	/** A narrow cell: too few said short, over two lines at most, so the row never grows mid-round (its tip says all). */
	isNarrow?: boolean;
}) {
	const { verdict, isMain } = props;
	const isTooFew = isTooFewOf(verdict);
	const { tone } = questionResultOf(verdict, props.roundStop);
	const graph = (
		<NoiseBand
			source={verdict}
			tone={tone}
			isMain={isMain}
			isTooFew={isTooFew}
		/>
	);
	return (
		<NoiseTip
			tip={props.tip}
			onPress={props.onCases}
			className="interval-mark"
			label={`${identifierOf(verdict.reading)}: ${isTooFew ? "too few to tell" : `${figureOf(verdict)}, confidence interval ${intervalWordsOf(verdict)}`}${verdict.spread ? `, noise band ${scoreSpanWordsOf(verdict, verdict.spread)}` : ""}`}
		>
			{isTooFew && isMain ? (
				<span className="interval-few">
					{props.isNarrow
						? `too few · ${verdict.n} of ${props.conversations}`
						: `too few ${unitWordsOf({ ...verdict, n: 2 })} · ${verdict.n} of ${props.conversations} judged`}
				</span>
			) : (
				<IntervalWithWords
					words={isTooFew ? "" : intervalWordsOf(verdict)}
					graph={graph}
					isMain={isMain}
				/>
			)}
		</NoiseTip>
	);
}

/** A list's main question, scaled as its grader says (a pairwise one by its win rate). */
const scoredOf = (main: MainResult) => ({
	...main,
	grader: main.grader ?? "pairwise",
});

/** A list's main question read too early: fewer judged than a result needs. */
const isMainTooFewOf = ({ n, needed }: MainResult): boolean => n < needed;

/** A list row's tip: the main question's result, its noise band, how it reads, its scale. */
function mainTipOf(main: MainResult): NoiseTipSays {
	const scored = scoredOf(main);
	const { mark, word } = outcomeResultOf(main.word);
	return {
		title: `${main.question} · ${main.version}`,
		rows: [
			[
				"result",
				isMainTooFewOf(main)
					? `can't tell · too few conversations: ${main.n} judged, a result needs ${main.needed}`
					: `${figureOf(scored)} (${intervalWordsOf(scored)})`,
			],
			[
				"noise band",
				main.spread
					? `${scoreSpanWordsOf(scored, main.spread)}. ${NOISE_BAND_TOLD}`
					: "not measured",
			],
			["reads", `${mark ? `${mark} ` : ""}${word}`],
		],
		how: `How to read: ${scaleWordsOf(scored, "the original", main.version)}.`,
	};
}

/** The result word beside a list's chart, in its tone: `▲ better`, `~ can't tell`. */
function MainWord({ word }: { word: string }) {
	const { mark, tone } = outcomeResultOf(word);
	return (
		<span
			className={toneClassOf(tone)}
		>{`${mark ? `${mark} ` : ""}${word}`}</span>
	);
}

const toneClassOf = (tone: ResultTone) =>
	tone === "plain" ? "xp-faint" : `xp-${tone}`;

/** The version list's chart: the main question's graph alone; too few judged, its words in its place. */
export function VersionInterval({ main }: { main: MainResult }) {
	const { tone } = outcomeResultOf(main.word);
	return (
		<NoiseTip tip={mainTipOf(main)} className="interval-mark">
			{isMainTooFewOf(main) ? (
				<span className="interval-few">too few conversations</span>
			) : (
				<NoiseBand source={scoredOf(main)} tone={tone} />
			)}
		</NoiseTip>
	);
}

/** The experiments list's chart: the main question's words, graph and result word; too few, `~ can't tell · too few`. */
export function ExperimentInterval({ main }: { main: MainResult }) {
	const { tone } = outcomeResultOf(main.word);
	return (
		<NoiseTip tip={mainTipOf(main)} className="interval-mark list-interval">
			{isMainTooFewOf(main) ? (
				<>
					<MainWord word="can't tell" />
					<span className="xp-faint"> · too few</span>
				</>
			) : (
				<>
					<IntervalWithWords
						words={intervalWordsOf(scoredOf(main))}
						graph={<NoiseBand source={scoredOf(main)} tone={tone} />}
					/>
					<MainWord word={main.word} />
				</>
			)}
		</NoiseTip>
	);
}
