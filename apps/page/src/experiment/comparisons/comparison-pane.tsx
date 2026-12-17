// A comparison opened: what it found, what was decided on it, what was changed, where it gained and lost and how sure that
// is, then its pairs under their cases, the worse case first.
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
import {
	type CasePairs,
	pairsByCase,
	sentRows,
	sharePercent,
	signedGrade,
	worseFirst,
} from "@graph-bench/contracts";
import { useEffect, useRef, useState } from "react";
import { RequestContext } from "../../lab";
import { countOf, percentOf } from "../../lib/amount-words";
import { Explained } from "../../lib/explained";
import { isTextField } from "../../lib/text-field";
import { usePaneSteps } from "../../lib/tool-page";
import { labOfVariant } from "../idea-pane";
import {
	endCalibration,
	isCalibrating,
	leftToCalibrate,
	sawPair,
} from "./calibration";
import { CalibrationWarning } from "./calibration-warning";
import { Decided, VerdictWord } from "./comparison-words";
import {
	judgesOf,
	progressOf,
	rowsOf,
	useComparisonDetail,
} from "./comparisons-reading";
import { DiffChips, Outcome, PairCase, PairOpen, RESULTS } from "./pair";
import { SAYS } from "./says";
import { numberOf, VersionNumber } from "./version-name";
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
	onCalibrate: () => void;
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
			{!isCalibrating(comparison) && (
				<CalibrationWarning
					held={held}
					versions={[comparison.a, comparison.b]}
				/>
			)}
			{isCalibrating(comparison) ? (
				<StillCalibrating {...props} />
			) : !numbers ? (
				<>
					{kind !== "selfCheck" && <WhatChanged {...props} />}
					<p className="cp-none">
						<VerdictWord comparison={comparison} />{" "}
						{comparison.judgesIn?.[0] ?? progressOf(comparison)}
					</p>
					{comparison.judgesIn?.slice(1).map((line) => (
						<p key={line} className="cp-none failed" data-testid="judge-failed">
							{line}
						</p>
					))}
					<SentWith {...props} />
					{/* its samples, read while the judges are at work; what they found comes at the end */}
					{kind !== "selfCheck" && <Pairs {...props} />}
				</>
			) : kind === "selfCheck" ? (
				<>
					<SelfCheck held={held} comparison={comparison} />
					<SentWith {...props} />
				</>
			) : (
				<>
					<VerdictHead
						{...{ held, comparison, numbers }}
						onCalibrate={props.onCalibrate}
					/>
					{(decision || opinions.length > 0) && (
						<div className="cp-decision">
							{decision && <Decided decision={decision} under={comparison} />}
							<Peers opinions={opinions} />
						</div>
					)}
					<ByCriterion
						{...{ held, comparison, numbers }}
						checks={props.checks}
					/>
					<HowSure {...{ held, comparison, numbers }} />
					<SentWith {...props} />
					<WhatChanged {...props} />
					<Pairs {...props} />
				</>
			)}
		</div>
	);
}

/** What both sides were sent with, and who judged: none of it is in the message diff. Model and effort in sight; a setting the sides differ on is marked. */
function SentWith(props: {
	held: ExperimentComparisons;
	comparison: Comparison;
}) {
	const { held, comparison } = props;
	const reading = useComparisonDetail(comparison);
	if (!reading || !("value" in reading)) return null;
	const rows = sentRows(reading.value, {
		a: numberOf(held, comparison.a),
		b: numberOf(held, comparison.b),
	});
	const head = rows.filter(
		(row) => row.label === "model" || row.label === "effort",
	);
	const differ = rows.filter((row) => row.differs).length;
	return (
		<details className="cp-sure cp-sent" data-testid="sent-with">
			<summary>
				sent with{" "}
				{head.map((row, at) => (
					<span key={row.label} className={row.differs ? "differs" : undefined}>
						{at > 0 && " · "}
						{row.label === "effort" ? `effort ${row.words}` : row.words}
					</span>
				))}
				{differ > 0 && (
					<b className="differs">
						{" "}
						{differ === 1 ? "1 setting differs" : `${differ} settings differ`}
					</b>
				)}
			</summary>
			<dl>
				{rows.map(({ label, words, differs }) => (
					<div key={label} className={differs ? "differs" : undefined}>
						<dt>{label}</dt>
						<dd>{words}</dd>
					</div>
				))}
			</dl>
		</details>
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

/** In place of all it found while a human calibrates: how many are left, and the way on or out. */
function StillCalibrating(props: {
	comparison: Comparison;
	onCalibrate: () => void;
}) {
	const { comparison } = props;
	const [problem, setProblem] = useState<string>();
	const [isDropping, setDropping] = useState(false);
	const left = leftToCalibrate(comparison);
	const picked = comparison.calibration?.judged.count ?? 0;
	// nothing to step through here
	usePaneSteps("pair", -1, 0, () => undefined);
	const end = async (how: "finish" | "giveUp") => {
		// the bench then answers with all of it again
		const answer = await endCalibration(comparison.n, how);
		if ("problem" in answer) setProblem(answer.problem);
	};
	const goOn = left === 0 ? () => end("finish") : props.onCalibrate;
	const onKey = useRef(goOn);
	onKey.current = goOn;
	useEffect(() => {
		// Enter on the panel presses the way on
		const press = (event: KeyboardEvent) => {
			if (event.key !== "Enter" || isTextField(event.target)) return;
			if ((event.target as HTMLElement).closest?.("button, a, summary")) return;
			event.preventDefault();
			onKey.current();
		};
		window.addEventListener("keydown", press);
		return () => window.removeEventListener("keydown", press);
	}, []);
	return (
		<div className="cp-card" data-testid="still-calibrating">
			<h4>
				Correcting the judges ·{" "}
				{left
					? `${left} of ${comparison.calibration?.judged.of ?? left} left`
					: "all picked"}
			</h4>
			<p>The result stays hidden until you finish or give up.</p>
			{problem && <p role="status">{problem}</p>}
			<div className="cp-card-acts">
				<button type="button" className="cp-primary" onClick={goOn}>
					{left ? "go on correcting" : "finish, show the result"}
				</button>
				{left === 0 && (
					<button
						type="button"
						className="cp-quiet"
						onClick={props.onCalibrate}
					>
						look at them again
					</button>
				)}
				<span className="cp-grow" />
				{isDropping ? (
					<span className="cp-drop">
						drop {picked} {picked === 1 ? "pick" : "picks"}?{" "}
						<button type="button" onClick={() => end("giveUp")}>
							yes
						</button>{" "}
						·{" "}
						<button type="button" onClick={() => setDropping(false)}>
							no
						</button>
					</span>
				) : (
					<button
						type="button"
						className="cp-drop"
						onClick={() => setDropping(true)}
					>
						give up, drop my picks
					</button>
				)}
			</div>
		</div>
	);
}

export const ComparisonTitle = (props: {
	held: ExperimentComparisons;
	comparison: Comparison;
}) => (
	<span className="cp-title">
		Comparison between{" "}
		<VersionNumber held={props.held} of={props.comparison.a} /> and{" "}
		{props.comparison.kind === "selfCheck" ? (
			"itself"
		) : (
			<VersionNumber held={props.held} of={props.comparison.b} />
		)}
	</span>
);

const ofAll = ({ count, of }: { count: number; of: number }) =>
	percentOf(count / of);

/** The judge held against itself: one version's own answers, each pair in both orders. No side can be the better one. */
function SelfCheck(props: {
	held: ExperimentComparisons;
	comparison: Comparison;
}) {
	const { held, comparison } = props;
	const { consistency, share, second, longer } = comparison.numbers ?? {};
	return (
		<div className="cp-head" data-testid="verdict">
			<p className="cp-big">
				<Explained says={SAYS.selfCheck}>
					<span className="cp-verdict look">self-check</span>
				</Explained>
				{share && (
					<>
						<Explained says={SAYS.winRate}>win rate</Explained>{" "}
						<b>{sharePercent(share.value)}%</b>
					</>
				)}
				<Explained says={SAYS.consistency}>consistency</Explained>{" "}
				<b>{consistency ? ofAll(consistency) : "not measured"}</b>
			</p>
			<p>
				{numberOf(held, comparison.a)} against itself: a win rate near 50 says
				the judge favours no side.{" "}
				{consistency
					? `Each pair was read twice, the second time the other way round: the same one was picked in ${consistency.count} of ${consistency.of}.`
					: "No pair was read both ways round."}
			</p>
			<p className="quiet">
				{second && `position bias ${ofAll(second)}`}
				{longer && `, length bias ${ofAll(longer)}`}; 50 is none.{" "}
				{judgesOf(comparison)}.
			</p>
		</div>
	);
}

// ── its pairs ────────────────────────────────────────────────────────────

const CALIBRATION_DIFFERS = "you differ";
/** How the judges' pick ended, or where the human picked otherwise. */
type PairGroup = PairResult | typeof CALIBRATION_DIFFERS;
const GROUPS: PairGroup[] = [...RESULTS, CALIBRATION_DIFFERS];
const isIn = (
	{ result, calibration }: ComparedPair,
	group: PairGroup,
): boolean =>
	group === CALIBRATION_DIFFERS
		? calibration !== undefined && calibration.result !== result
		: result === group;

interface PairsProps {
	held: ExperimentComparisons;
	comparison: Comparison;
	pair?: number;
	/** A reply: the pair that read it is opened, and in sight. */
	reads?: string;
	onCalibrate: () => void;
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

/** A pair's sides that an dedicated judge flagged. */
const isFlagged = (pair: ComparedPair) =>
	Boolean(pair.a.flags?.length || pair.b.flags?.length);

/** A pair where a guardrail's two sides differ: its grade, or its script's answer. */
const onGuardrail = (pair: ComparedPair, guardrails: ReadonlySet<string>) =>
	[...guardrails].some(
		(guardrail) =>
			(pair.a.grades?.[guardrail] !== undefined &&
				pair.a.grades[guardrail] !== pair.b.grades?.[guardrail]) ||
			pair.a.checks?.find((each) => each.name === guardrail)?.pass !==
				pair.b.checks?.find((each) => each.name === guardrail)?.pass,
	);

type Flagged = "all" | "flagged" | "unflagged";

function PairsRead(props: PairsProps & { detail: ComparisonDetail }) {
	const { pairs } = props.detail;
	const [chosen, setChosen] = useState<PairGroup>();
	const [criterion, setCriterion] = useState("");
	const [flagged, setFlagged] = useState<Flagged>("all");
	const [guardrailOnly, setGuardrailOnly] = useState(false);
	const [opened, setOpened] = useState<number | null>();
	// entered fresh, every case starts folded: only a pair linked to is open, and its case with it
	const linked = pairs.find(
		({ n, a, b }) =>
			n === props.pair ||
			(props.reads && [a.address, b.address].includes(props.reads)),
	);
	const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(
		() => new Set(linked ? [linked.case] : []),
	);
	/** Gone to by the pane's arrows: its head comes under the title. */
	const [gone, setGone] = useState<number>();
	const of = (group: PairGroup) => pairs.filter((pair) => isIn(pair, group));
	const guardrails = new Set(
		(props.comparison.numbers?.guardrails ?? []).map(
			(guardrail) => guardrail.name,
		),
	);
	const criteria = [
		...new Set(pairs.flatMap((pair) => Object.keys(pair.a.grades ?? {}))),
	];
	const kept = (pair: ComparedPair) =>
		(!chosen || isIn(pair, chosen)) &&
		(!criterion ||
			(pair.a.grades?.[criterion] !== undefined &&
				pair.a.grades[criterion] !== pair.b.grades?.[criterion])) &&
		(flagged === "all" || isFlagged(pair) === (flagged === "flagged")) &&
		(!guardrailOnly || onGuardrail(pair, guardrails));
	const read = pairs.find(
		({ n, a, b }) =>
			n === props.pair ||
			(props.reads && [a.address, b.address].includes(props.reads)),
	);
	const first =
		chosen ?? read?.result ?? GROUPS.find((group) => of(group).length > 0);
	const cases = casesFirst(pairsByCase(pairs), first)
		.map((each) => ({ ...each, shown: each.pairs.filter(kept) }))
		.filter((each) => each.shown.length > 0);
	const ordered = cases.flatMap((each) => each.shown);
	const openedPair = opened === undefined ? read?.n : opened;
	const unfold = (of: string) => setUnfolded((was) => new Set([...was, of]));
	const fold = (of: string) =>
		setUnfolded((was) => new Set([...was].filter((each) => each !== of)));
	// through all that is listed, case after case
	usePaneSteps(
		"pair",
		ordered.findIndex((pair) => pair.n === openedPair),
		ordered.length,
		(to) => {
			const pair = ordered[to];
			if (pair) unfold(pair.case);
			setOpened(pair?.n);
			setGone(pair?.n);
		},
	);
	const most = Math.max(...pairsByCase(pairs).map((each) => each.pairs.length));
	const names = { a: numberOf(props.held, props.comparison.a) };

	return (
		<>
			<div className="cp-first">
				<h3>
					Cases{" "}
					<span>
						{countOf(pairsByCase(pairs).length, "case")} ·{" "}
						{countOf(most, "sample")} each
					</span>
				</h3>
				<span className="cp-grow" />
				<div className="cp-tally">
					<button
						type="button"
						aria-pressed={chosen === undefined}
						onClick={() => setChosen(undefined)}
					>
						all {pairs.length}
					</button>
					{GROUPS.filter((group) => of(group).length > 0).map((group) => (
						<button
							type="button"
							key={group}
							className={`dt-chip is-${group.replace(" ", "-")}`}
							aria-pressed={chosen === group}
							onClick={() => {
								setChosen(group);
							}}
						>
							{RESULTS.includes(group as PairResult) && (
								<i className={`cp-dot is-${group.replace(" ", "-")}`} />
							)}
							{group === "won" || group === "lost" || group === "tied"
								? `${group === "won" ? `${names.a} won` : group} ${of(group).length}`
								: `${group} ${of(group).length}`}
						</button>
					))}
				</div>
			</div>
			{(criteria.length > 0 ||
				pairs.some(isFlagged) ||
				guardrails.size > 0) && (
				<div className="cp-filters">
					{criteria.length > 0 && (
						<label>
							where{" "}
							<select
								value={criterion}
								onChange={(event) => setCriterion(event.target.value)}
							>
								<option value="">any criterion</option>
								{criteria.map((each) => (
									<option key={each} value={each}>
										{each}
									</option>
								))}
							</select>{" "}
							differs
						</label>
					)}
					{pairs.some(isFlagged) && (
						<div className="cp-tally">
							{(["all", "flagged", "unflagged"] as const).map((each) => (
								<button
									type="button"
									key={each}
									aria-pressed={flagged === each}
									onClick={() => setFlagged(each)}
								>
									{
										{
											all: "all",
											flagged: "with flags",
											unflagged: "no flags",
										}[each]
									}
								</button>
							))}
						</div>
					)}
					{guardrails.size > 0 && (
						<button
							type="button"
							className="cp-guardrail-filter"
							aria-pressed={guardrailOnly}
							onClick={() => setGuardrailOnly(!guardrailOnly)}
						>
							where a guardrail differs
						</button>
					)}
				</div>
			)}
			{cases.length === 0 && <p className="cp-none">no sample shown</p>}
			{cases.map((each) => {
				const isFolded = !unfolded.has(each.case);
				return (
					<section
						key={each.case}
						className="cp-case"
						data-testid="compared-case"
					>
						<button
							type="button"
							className="cp-case-row"
							aria-expanded={!isFolded}
							onClick={() => (isFolded ? unfold(each.case) : fold(each.case))}
						>
							<span className="cp-cid">
								<PairCase pair={each.pairs[0] as ComparedPair} />
							</span>
							<span
								className="cp-dots"
								title={`${names.a}'s result on each sample`}
							>
								{each.pairs.map((pair) =>
									pair.result ? (
										<Outcome key={pair.n} result={pair.result} />
									) : (
										<i key={pair.n} className="cp-dot" />
									),
								)}
							</span>
							<span
								className={`cp-apart ${each.apart === undefined ? "" : each.apart > 0.05 ? "up" : each.apart < -0.05 ? "down" : ""}`}
								title={`${names.a}'s mean grade less the other's`}
							>
								{each.apart === undefined ? "" : signedGrade(each.apart)}
							</span>
						</button>
						{!isFolded &&
							each.shown.map((pair) => (
								<PairSection
									key={pair.n}
									held={props.held}
									comparison={props.comparison}
									pair={pair}
									facts={props.detail.facts[pair.case]}
									open={pair.n === openedPair}
									isGoneTo={pair.n === (gone ?? read?.n)}
									onToggle={() =>
										setOpened(pair.n === openedPair ? null : pair.n)
									}
								/>
							))}
					</section>
				);
			})}
		</>
	);
}

/** The cases with most pairs in the group first; between them, the worse first, or the better for won. */
function casesFirst(
	cases: CasePairs[],
	group: PairGroup | undefined,
): CasePairs[] {
	const shareIn = (each: CasePairs) =>
		group === undefined
			? 0
			: each.pairs.filter((pair) => isIn(pair, group)).length /
				each.pairs.length;
	const towards = group === "won" ? -1 : 1;
	return [...cases].sort(
		(one, other) =>
			shareIn(other) - shareIn(one) || towards * worseFirst(one, other),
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
					{pair.result ? (
						<Outcome result={pair.result} />
					) : (
						<em title="its judges are at work; what they found comes at the end">
							judging
						</em>
					)}
					<span className="cp-nth">sample {pair.nth}</span>
					<span className="cp-g">
						{pair.a.grade !== undefined && (
							<>
								{pair.a.grade} vs {pair.b.grade}
							</>
						)}
					</span>
					{pair.result && !open && <DiffChips pair={pair} />}
				</button>
			</div>
			{open && <PairOpen {...props} />}
		</section>
	);
}
