// A comparison opened: what was changed, what it found, what was decided, then its pairs, the lost ones first. A block for
// the whole and one inside each pair, read the same way: a few lines, and a press that gives the rest.
import type {
	ComparedPair,
	Comparison,
	ExperimentComparisons,
	PairResult,
	Side,
} from "@graph-bench/contracts";
import { useEffect, useState } from "react";
import { countOf, percentOf } from "../../lib/amount-words";
import { ChangedBetween, labOfVariant } from "../idea-pane";
import {
	endJudging,
	isBeingJudgedByHuman,
	judgingWords,
	leftToJudge,
	sawPair,
} from "./blind-judging";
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
import { JudgingWarning } from "./judging-warning";
import { Block, PairJudgment, PairReplies, RESULTS } from "./pair";
import { PairsPage } from "./pairs-page";
import { ScaleWords } from "./rubric-button";

export function ComparisonPane(props: {
	held: ExperimentComparisons;
	comparison: Comparison;
	/** The pair read over the whole window. */
	pair?: number;
	onPair: (pair: number | undefined) => void;
	/** A human judges it themselves, blind. */
	onJudge: () => void;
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
			{!isBeingJudgedByHuman(comparison) && (
				<JudgingWarning held={held} versions={[comparison.a, comparison.b]} />
			)}
			{isBeingJudgedByHuman(comparison)
				? null
				: kind !== "same" && <WhatChanged {...props} />}
			{isBeingJudgedByHuman(comparison) ? (
				<StillJudging {...props} />
			) : !numbers ? (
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

/** In place of all it found while its human judge has not finished: how many are left, and the way on or out. */
function StillJudging(props: { comparison: Comparison; onJudge: () => void }) {
	const { comparison } = props;
	const [problem, setProblem] = useState<string>();
	const end = async (how: "finish" | "giveUp") => {
		// the bench then answers with all of it again
		const answer = await endJudging(comparison.n, how);
		if ("problem" in answer) setProblem(answer.problem);
	};
	return (
		<div data-testid="still-judging">
			<p className="cp-line head">
				<b>{judgingWords(comparison)}</b>
			</p>
			<p>
				What the judges found, the pairs and the grades are shown again once you
				finish or give up.
			</p>
			{problem && <p role="status">{problem}</p>}
			<p className="cp-first">
				{leftToJudge(comparison) === 0 && (
					<button type="button" className="cp-go" onClick={() => end("finish")}>
						finish
					</button>
				)}
				<button type="button" className="cp-go" onClick={props.onJudge}>
					{leftToJudge(comparison) ? "go on judging" : "look at them again"}
				</button>
				<button type="button" className="cp-go" onClick={() => end("giveUp")}>
					give up, drop my picks
				</button>
			</p>
		</div>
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
	const { numbers, judges, human, choseBy, failed } = comparison;
	if (!numbers) return null;
	const { share, grades, pairs, alike, longer, second, words } = numbers;
	const version = held.versions.find((each) => each.key === comparison.a);
	const opinions = version?.opinions ?? [];
	const checks = version?.checks ?? [];
	const rubric = held.rubrics.find((each) => each.n === comparison.rubric);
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
					{human?.found && (
						<span className="cp-line" data-testid="human-found">
							<span>
								a human judged {human.judged.count} of them:{" "}
								<b>{human.found.a}</b> for it, <b>{human.found.b}</b> for the
								other, {human.found.ties} no difference; as the judges on{" "}
								{human.found.asJudges.count} of {human.found.asJudges.of}
							</span>
						</span>
					)}
					{choseBy && (
						<span className="cp-line">
							the answers of “{nameOf(held, comparison[choseBy.side])}” are
							those that chose it (compare:{choseBy.n})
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
				<b>judged by</b>{" "}
				{[
					`${countOf(judges.of, "judge")}, blind, none of them the agent that wrote a version`,
					rubric?.judge && `by the instructions ${rubric.judge}`,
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
				<b>the replies</b>{" "}
				{[
					comparison.replies && `read as ${comparison.replies}`,
					`${Math.round(words.a)} words against ${Math.round(words.b)}`,
					...(["a", "b"] as const).map(
						(side) =>
							failed[side] > 0 &&
							`${countOf(failed[side], "failed send")} of “${nameOf(held, comparison[side])}” left out`,
					),
					pairs.noPick > 0 && `${countOf(pairs.noPick, "pair")} with no pick`,
					comparison.messagesLeftOut > 0 &&
						`${countOf(comparison.messagesLeftOut, "message")} that differ kept from the judges`,
				]
					.filter(Boolean)
					.join("; ")}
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
	onJudge: () => void;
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
					onJudge={props.onJudge}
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
				{!props.comparison.human && (
					<button type="button" className="cp-go" onClick={props.onJudge}>
						judge blind
					</button>
				)}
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
	const { pair, open, comparison } = props;
	useEffect(() => {
		if (open) sawPair(comparison.n, pair.n);
	}, [open, comparison.n, pair.n]);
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
