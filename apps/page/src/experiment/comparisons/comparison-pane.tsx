// A comparison opened: what was changed, what it found, what was decided, then its pairs, the lost ones first. A block for
// the whole and one inside each pair, read the same way: a few lines, and a press that gives the rest.
import type {
	ComparedPair,
	Comparison,
	ExperimentComparisons,
	PairResult,
	Side,
} from "@graph-bench/contracts";
import { useState } from "react";
import { countOf, percentOf } from "../../lib/amount-words";
import { ChangedBetween, labOfVariant } from "../idea-pane";
import {
	A_PAIR,
	Apart,
	CriterionSteps,
	Decided,
	GradeTable,
	ShareLine,
	VerdictWord,
} from "./comparison-words";
import {
	nameOf,
	progressOf,
	rowsOf,
	useComparisonDetail,
} from "./comparisons-reading";
import { Block, PairJudgment, PairReplies, RESULTS } from "./pair";
import { PairsPage } from "./pairs-page";
import { ScaleWords } from "./rubric-button";

export function ComparisonPane(props: {
	held: ExperimentComparisons;
	comparison: Comparison;
	/** The pair read over the whole window. */
	pair?: number;
	onPair: (pair: number | undefined) => void;
}) {
	const { held, comparison } = props;
	const { kind, numbers } = comparison;
	const decision = rowsOf(held).find(
		(row) => row.comparison === comparison,
	)?.decision;
	return (
		<div
			className="cp-pane"
			data-testid="opened-comparison"
			data-component="experiment-comparison"
		>
			{kind !== "same" && <WhatChanged {...props} />}
			{!numbers ? (
				<p className="cp-none">
					<VerdictWord comparison={comparison} /> {progressOf(comparison)}
				</p>
			) : kind === "same" ? (
				<Itself comparison={comparison} />
			) : (
				<>
					<WholeBlock held={held} comparison={comparison} />
					{decision && (
						<div className="cp-decision">
							<Decided held={held} decision={decision} dated />
						</div>
					)}
					<Pairs {...props} />
				</>
			)}
		</div>
	);
}

/** The difference of the two requests, on a case both answered; before there is a pair, on a call both were tried on. */
function WhatChanged(props: {
	held: ExperimentComparisons;
	comparison: Comparison;
}) {
	const { held, comparison } = props;
	const reading = useComparisonDetail(comparison);
	if (!reading) return null;
	const pair = "value" in reading ? reading.value.pairs[0] : undefined;
	const variantOf = (side: Side) =>
		pair
			? /^v:([^/]+)/.exec(pair[side].address)?.[1]
			: held.versions.find((each) => each.key === comparison[side])?.variant;
	const [variant, against] = [variantOf("a"), variantOf("b")];
	if (!variant || !against) return null;
	// with no pair yet the two may be of two cases, whose messages differ by themselves: said by neither
	if (!pair && labOfVariant(variant) !== labOfVariant(against)) return null;
	return (
		<ChangedBetween
			variant={variant}
			against={against}
			from={nameOf(held, comparison.b)}
		/>
	);
}

export const ComparisonTitle = (props: {
	held: ExperimentComparisons;
	comparison: Comparison;
}) => (
	<span className="cp-title">
		{nameOf(props.held, props.comparison.a)} <small>against</small>{" "}
		{props.comparison.kind === "same"
			? "itself"
			: nameOf(props.held, props.comparison.b)}
	</span>
);

const ofAll = ({ count, of }: { count: number; of: number }) =>
	percentOf(count / of);

function WholeBlock(props: {
	held: ExperimentComparisons;
	comparison: Comparison;
}) {
	const { held, comparison } = props;
	const { numbers, judges, choseBy, failed } = comparison;
	if (!numbers) return null;
	const { share, grades, pairs, alike, longer, second, words } = numbers;
	const version = held.versions.find((each) => each.key === comparison.a);
	const opinions = version?.opinions ?? [];
	const checks = version?.checks ?? [];
	const rubric = held.rubrics.find((each) => each.n === comparison.rubric);
	const lost = failed.a + failed.b;
	return (
		<Block
			className="whole"
			lines={
				<>
					<span className="cp-line head">
						<VerdictWord comparison={comparison} /> <Apart step={grades} />
						{grades && (
							<span>
								<b>{grades.a.toFixed(1)}</b> against{" "}
								<b>{grades.b.toFixed(1)}</b> of 10
							</span>
						)}
						<small>{countOf(judges.of, "judge")}, blind</small>
					</span>
					<span className="cp-line">
						<ShareLine numbers={numbers} />
						<span>
							<b>{percentOf(share.value)}</b> of the picks,{" "}
							{percentOf(share.low)} to {percentOf(share.high)}
						</span>
						{alike && <span>{percentOf(alike.share)} at similar length</span>}
						<span>
							{countOf(numbers.cases, "case")},{" "}
							{numbers.answersEach &&
								`${countOf(numbers.answersEach, "answer")} each: `}
							<span title={A_PAIR}>
								{countOf(pairs.won + pairs.lost + pairs.tied, "pair")}
							</span>
							, {judges.of === 1 ? "read" : "shared"} by{" "}
							{countOf(judges.of, "judge")}
						</span>
					</span>
					<span className="cp-line">
						<CriterionSteps numbers={numbers} />
					</span>
					{opinions.length + checks.length > 0 && (
						<span className="cp-line">
							{opinions.map((opinion) => (
								<span key={`${opinion.by}${opinion.at}`}>
									{opinion.by}: <b>{opinion.kind}</b>
								</span>
							))}
							{new Set(opinions.map((opinion) => opinion.kind)).size > 1 && (
								<span className="cp-differ">they disagree</span>
							)}
							{checks.map((check) => (
								<span key={check.name}>
									{check.name} <b>{check.count}</b>/{check.of}
								</span>
							))}
						</span>
					)}
					{choseBy !== undefined && (
						<span className="cp-line">
							the answers of “{nameOf(held, comparison.b)}” are those that chose
							it (compare:{choseBy})
						</span>
					)}
				</>
			}
		>
			<GradeTable
				numbers={numbers}
				asksOf={(name) =>
					rubric?.criteria.find((each) => each.name === name)?.asks
				}
			/>
			<ScaleWords />
			{opinions.map((opinion) => (
				<p key={`${opinion.by}${opinion.at}`}>
					<b>{opinion.by}</b> {opinion.kind}: {opinion.words}
				</p>
			))}
			<p>
				<b>the judge</b>{" "}
				{[
					rubric?.judge,
					comparison.replies && `replies as ${comparison.replies}`,
					comparison.fresh && "on answers none had read before",
					longer && `the longer reply won ${ofAll(longer)}`,
					second && `the one shown second ${ofAll(second)}`,
					comparison.againstItself &&
						`against itself the same pick on ${ofAll(comparison.againstItself)} (compare:${comparison.againstItself.n})`,
				]
					.filter(Boolean)
					.join("; ")}
			</p>
			<p>
				<b>the replies</b> {Math.round(words.a)} words against{" "}
				{Math.round(words.b)}
				{lost > 0 && `; ${countOf(lost, "failed send")} left out`}
				{pairs.noPick > 0 && `; ${countOf(pairs.noPick, "pair")} with no pick`}
				{comparison.messagesLeftOut > 0 &&
					`; ${countOf(comparison.messagesLeftOut, "message")} that differ kept from the judges`}
			</p>
		</Block>
	);
}

/** The judge held against itself: one version's own answers, each pair in both orders. No side can be the better one. */
function Itself(props: { comparison: Comparison }) {
	const { numbers, judges } = props.comparison;
	if (!numbers) return null;
	const { ordersAgree, second, longer } = numbers;
	return (
		<div className="cp-block whole">
			{ordersAgree && (
				<p className="cp-line head">
					<span>
						<b>{ofAll(ordersAgree)}</b> the same pick in both orders
					</span>
					<small>{countOf(judges.of, "judge")}, blind</small>
				</p>
			)}
			{ordersAgree && (
				<p className="cp-line">
					{ordersAgree.count} of {countOf(ordersAgree.of, "pair")}, two answers
					of one version
				</p>
			)}
			<p className="cp-line">
				{second && (
					<span>
						the reply shown second won <b>{ofAll(second)}</b>
					</span>
				)}
				{longer && (
					<span>
						the longer one <b>{ofAll(longer)}</b>
					</span>
				)}
				<span>even is 50%</span>
			</p>
		</div>
	);
}

// ── its pairs ────────────────────────────────────────────────────────────

function Pairs(props: {
	held: ExperimentComparisons;
	comparison: Comparison;
	pair?: number;
	onPair: (pair: number | undefined) => void;
}) {
	const reading = useComparisonDetail(props.comparison);
	const [chosen, setChosen] = useState<PairResult>();
	const [opened, setOpened] = useState<number | null>();
	if (!reading || "problem" in reading)
		return (
			<p className="cp-none">
				{reading
					? `its pairs could not be read (${reading.problem})`
					: "reading its pairs…"}
			</p>
		);
	const { pairs } = reading.value;
	const of = (result: PairResult) =>
		pairs.filter((pair) => pair.result === result);
	const first = chosen ?? RESULTS.find((result) => of(result).length > 0);
	const ordered = [
		...pairs.filter((pair) => pair.result === first),
		...pairs.filter((pair) => pair.result !== first),
	];
	const openedPair = opened === undefined ? ordered[0]?.n : opened;
	return (
		<>
			{props.pair !== undefined && (
				<PairsPage
					held={props.held}
					comparison={props.comparison}
					detail={reading.value}
					pair={props.pair}
					onPair={props.onPair}
				/>
			)}
			<div className="cp-first">
				<button
					type="button"
					className="cp-go"
					onClick={() => props.onPair(openedPair ?? ordered[0]?.n)}
				>
					read the pairs
				</button>
				<span className="cp-grow" />
				<span>of the {pairs.length} pairs, first:</span>
				{RESULTS.filter((result) => of(result).length > 0).map((result) => (
					<button
						type="button"
						key={result}
						className="dt-chip"
						aria-pressed={first === result}
						onClick={() => {
							setChosen(result);
							setOpened(of(result)[0]?.n);
						}}
					>
						{of(result).length} {result}
					</button>
				))}
			</div>
			{ordered.map((pair, index) => {
				const next = ordered[index + 1];
				return (
					<PairSection
						key={pair.n}
						held={props.held}
						comparison={props.comparison}
						pair={pair}
						open={pair.n === openedPair}
						onToggle={() => setOpened(pair.n === openedPair ? null : pair.n)}
						onNext={next && (() => setOpened(next.n))}
					/>
				);
			})}
		</>
	);
}

function PairSection(props: {
	held: ExperimentComparisons;
	comparison: Comparison;
	pair: ComparedPair;
	open: boolean;
	onToggle: () => void;
	onNext?: () => void;
}) {
	const { pair, open } = props;
	return (
		<section
			className={open ? "cp-pair open" : "cp-pair"}
			data-testid="compared-pair"
		>
			<div className="cp-row">
				<button type="button" aria-expanded={open} onClick={props.onToggle}>
					<em className={`is-${pair.result.replace(" ", "-")}`}>
						{pair.result}
					</em>
					<span>
						{pair.case}
						{pair.of > 1 && (
							<small>
								{" "}
								{pair.nth} of {pair.of}
							</small>
						)}
					</span>
					{!open && pair.a.grade !== undefined && (
						<span>
							<b>{pair.a.grade}</b> against <b>{pair.b.grade}</b>
						</span>
					)}
				</button>
				{open && props.onNext && (
					<button type="button" className="cp-next" onClick={props.onNext}>
						next ↓
					</button>
				)}
			</div>
			{open && (
				<>
					<PairJudgment {...props} />
					<PairReplies {...props} />
				</>
			)}
		</section>
	);
}
