// A comparison opened: what it found, what was decided on it, what was changed, where it gained and lost and how sure that
// is, then its pairs, the lost ones first.
import type {
	CaseFacts,
	ComparedPair,
	Comparison,
	ComparisonDetail,
	ExperimentComparisons,
	MandateCheck,
	PairResult,
	Side,
} from "@graph-bench/contracts";
import { useEffect, useRef, useState } from "react";
import { RequestContext } from "../../lab";
import { percentOf } from "../../lib/amount-words";
import { Explained } from "../../lib/explained";
import { usePaneSteps } from "../../lib/tool-page";
import { labOfVariant } from "../idea-pane";
import {
	endJudging,
	isBeingJudgedByHuman,
	judgingWords,
	leftToJudge,
	sawPair,
} from "./blind-judging";
import { Decided, VerdictWord } from "./comparison-words";
import {
	judgesOf,
	progressOf,
	rowsOf,
	useComparisonDetail,
} from "./comparisons-reading";
import { JudgingWarning } from "./judging-warning";
import { PairCase, PairJudgment, PairReplies, RESULTS } from "./pair";
import { SAYS } from "./says";
import { numberOf, VersionName } from "./version-name";
import { ByCriterion, HowSure, Peers, VerdictHead } from "./what-it-found";

export function ComparisonPane(props: {
	held: ExperimentComparisons;
	comparison: Comparison;
	/** The mandate's. */
	checks: MandateCheck[];
	/** The one an address names: opened, and in sight. */
	pair?: number;
	/** A reply: the pair that read it is opened, and in sight. */
	reads?: string;
	/** A human judges it themselves, blind. */
	onJudge: () => void;
}) {
	const { held, comparison } = props;
	const { kind, numbers } = comparison;
	const { opinions = [] } =
		held.versions.find((each) => each.key === comparison.a) ?? {};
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
			{isBeingJudgedByHuman(comparison) ? (
				<StillJudging {...props} />
			) : !numbers ? (
				<>
					{kind !== "same" && <WhatChanged {...props} />}
					<p className="cp-none">
						<VerdictWord comparison={comparison} /> {progressOf(comparison)}
					</p>
				</>
			) : kind === "same" ? (
				<Itself held={held} comparison={comparison} />
			) : (
				<>
					<VerdictHead {...{ held, comparison, numbers }} />
					{(decision || opinions.length > 0) && (
						<div className="cp-decision">
							{decision && <Decided decision={decision} under={comparison} />}
							<Peers opinions={opinions} />
						</div>
					)}
					<WhatChanged {...props} />
					<ByCriterion
						{...{ held, comparison, numbers }}
						checks={props.checks}
					/>
					<HowSure {...{ held, comparison, numbers }} />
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
		<RequestContext
			name="diff"
			cases={[
				{
					name: "",
					lab: labOfVariant(variant),
					variant,
					sides: [{ words: numberOf(held, comparison.b), variant: against }],
				},
			]}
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
		<VersionName held={props.held} of={props.comparison.a} /> <small>vs</small>{" "}
		{props.comparison.kind === "same" ? (
			"itself"
		) : (
			<VersionName held={props.held} of={props.comparison.b} />
		)}
	</span>
);

const ofAll = ({ count, of }: { count: number; of: number }) =>
	percentOf(count / of);

/** The judge held against itself: one version's own answers, each pair in both orders. No side can be the better one. */
function Itself(props: {
	held: ExperimentComparisons;
	comparison: Comparison;
}) {
	const { held, comparison } = props;
	const { ordersAgree, second, longer } = comparison.numbers ?? {};
	return (
		<div className="cp-head" data-testid="verdict">
			{ordersAgree && (
				<>
					<p className="cp-big">
						<Explained says={SAYS.itself}>
							<span className="cp-verdict look">self-agreement</span>
						</Explained>
						<b>{ofAll(ordersAgree)}</b>
					</p>
					<p>
						Each pair, two samples of {numberOf(held, comparison.a)}, was read
						twice, the second time the other way round: the same one was picked
						in <b>{ordersAgree.count}</b> of {ordersAgree.of}.
					</p>
				</>
			)}
			<p className="quiet">
				{second && `position bias ${ofAll(second)}`}
				{longer && `, length bias ${ofAll(longer)}`}; 50 is none.{" "}
				{judgesOf(comparison)}.
			</p>
		</div>
	);
}

// ── its pairs ────────────────────────────────────────────────────────────

const HUMAN_DIFFERS = "human differs";
/** How the judges' pick ended, or where the human picked otherwise. */
type PairGroup = PairResult | typeof HUMAN_DIFFERS;
const GROUPS: PairGroup[] = [...RESULTS, HUMAN_DIFFERS];
const isIn = ({ result, human }: ComparedPair, group: PairGroup): boolean =>
	group === HUMAN_DIFFERS
		? human !== undefined && human.result !== result
		: result === group;

interface PairsProps {
	held: ExperimentComparisons;
	comparison: Comparison;
	pair?: number;
	/** A reply: the pair that read it is opened, and in sight. */
	reads?: string;
	onJudge: () => void;
}
function Pairs(props: PairsProps) {
	const reading = useComparisonDetail(props.comparison);
	if (!reading || "problem" in reading)
		return (
			<p className="cp-none">
				{reading
					? `its pairs could not be read (${reading.problem})`
					: "reading its pairs…"}
			</p>
		);
	// another pair named opens on that one
	return (
		<PairsRead
			key={`${props.pair} ${props.reads}`}
			{...props}
			detail={reading.value}
		/>
	);
}

function PairsRead(props: PairsProps & { detail: ComparisonDetail }) {
	const { pairs } = props.detail;
	const [chosen, setChosen] = useState<PairGroup>();
	const [opened, setOpened] = useState<number | null>();
	/** Gone to by the pane's arrows: its head comes under the title. */
	const [gone, setGone] = useState<number>();
	const of = (group: PairGroup) => pairs.filter((pair) => isIn(pair, group));
	const read = pairs.find(
		({ n, a, b }) =>
			n === props.pair ||
			(props.reads && [a.address, b.address].includes(props.reads)),
	);
	const first =
		chosen ?? read?.result ?? GROUPS.find((group) => of(group).length > 0);
	const ordered = [
		...(first ? of(first) : []),
		...pairs.filter((pair) => !first || !isIn(pair, first)),
	];
	const openedPair = opened === undefined ? (read ?? ordered[0])?.n : opened;
	// through all that is listed: the chips say what comes first
	usePaneSteps(
		"pair",
		ordered.findIndex((pair) => pair.n === openedPair),
		ordered.length,
		(to) => {
			setOpened(ordered[to]?.n);
			setGone(ordered[to]?.n);
		},
	);

	return (
		<>
			<div className="cp-first">
				{!props.comparison.human && (
					<button type="button" className="cp-go" onClick={props.onJudge}>
						judge blind
					</button>
				)}
				<span className="cp-grow" />
				<span>of the {pairs.length} pairs, first:</span>
				{GROUPS.filter((group) => of(group).length > 0).map((group) => (
					<button
						type="button"
						key={group}
						className={`dt-chip is-${group.replace(" ", "-")}`}
						aria-pressed={first === group}
						onClick={() => {
							setChosen(group);
							setOpened(of(group)[0]?.n);
						}}
					>
						{of(group).length} {group}
					</button>
				))}
			</div>
			{ordered.map((pair) => (
				<PairSection
					key={pair.n}
					held={props.held}
					comparison={props.comparison}
					pair={pair}
					facts={props.detail.facts[pair.case]}
					open={pair.n === openedPair}
					isGoneTo={pair.n === (gone ?? read?.n)}
					onToggle={() => setOpened(pair.n === openedPair ? null : pair.n)}
				/>
			))}
		</>
	);
}

function PairSection(props: {
	held: ExperimentComparisons;
	comparison: Comparison;
	pair: ComparedPair;
	facts: CaseFacts | undefined;
	open: boolean;
	/** A reply led to it, or the pane's arrows. */
	isGoneTo: boolean;
	onToggle: () => void;
}) {
	const { pair, open, comparison, isGoneTo } = props;
	const root = useRef<HTMLElement>(null);
	useEffect(() => {
		if (isGoneTo) root.current?.scrollIntoView({ block: "start" });
	}, [isGoneTo]);
	useEffect(() => {
		if (open) sawPair(comparison.n, pair.n);
	}, [open, comparison.n, pair.n]);
	return (
		<section
			ref={root}
			className={open ? "cp-pair open" : "cp-pair"}
			data-testid="compared-pair"
		>
			<div className="cp-row">
				<button type="button" aria-expanded={open} onClick={props.onToggle}>
					<em className={`is-${pair.result.replace(" ", "-")}`}>
						{pair.result}
					</em>
					<span>
						<PairCase pair={pair} />
						{pair.of > 1 && (
							<small>
								{" "}
								{pair.nth} of {pair.of}
							</small>
						)}
					</span>
					{!open && pair.a.grade !== undefined && (
						<span>
							<b>{pair.a.grade}</b> vs <b>{pair.b.grade}</b>
						</span>
					)}
				</button>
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
