// The comparisons of an experiment, newest first, a line each: what against what, what it found and how sure, what was
// decided. A decision that stands on no comparison has a line of its own; a rubric that changed stands between two.
import {
	type Comparison,
	casesOutOf,
	type ExperimentComparisons,
	type Rubric,
	recordedWords,
	sharePercent,
	type VersionDecision,
} from "@graph-bench/contracts";
import { Fragment } from "react";
import { countOf } from "../../lib/amount-words";
import { momentOf, momentWordsOf } from "../../lib/local-time";
import { Waits } from "../../lib/pulse";
import type { IdeaRow } from "../idea-rows";
import { decidedWord, Earlier, unfinishedWord } from "./comparison-words";
import {
	type ComparisonRow,
	earlierDecisionsOf,
	importedWords,
	judgesOf,
	judgesWordOf,
	nameOf,
	ORIGINAL,
	progressOf,
} from "./comparisons-reading";
import { EvidenceLead, targetsOf } from "./criterion-evidence";
import { RubricLine, rubricsOver, type Unfolded } from "./rubric-line";
import { SAYS } from "./says";
import { type Pointing, pointed } from "./steps-graph";
import { DayLine, TipRow } from "./tip-row";
import { numberOf } from "./version-name";

export function ComparisonsList(props: {
	held: ExperimentComparisons;
	rows: ComparisonRow[];
	versions: IdeaRow[];
	/** `exp:19`, for where the earlier decisions are read. */
	experiment: string;
	opened?: string;
	pointing: Pointing;
	onOpen: (row: ComparisonRow) => void;
	/** Which rubrics are unfolded. */
	unfolded: Unfolded;
	onUnfold: (unfolded: Unfolded) => void;
}) {
	const { held, rows, pointing } = props;
	const over = rubricsOver(held, rows);
	const line = (rubric: Rubric | Omit<Rubric, "n">) => {
		const key = "n" in rubric ? rubric.n : "proposed";
		const isOpen = props.unfolded[key] ?? false;
		return (
			<RubricLine
				key={key}
				held={held}
				rubric={rubric}
				isOpen={isOpen}
				onToggle={() => props.onUnfold({ ...props.unfolded, [key]: !isOpen })}
			/>
		);
	};
	return (
		<div className="cp-list comparisons" data-testid="comparisons">
			{held.rubricProposed && line(held.rubricProposed)}
			{rows.length === 0 && <p className="cp-none">None yet.</p>}
			{rows.map((row, index) => {
				const { comparison, decision } = row;
				const graphed = comparison?.numbers && comparison.kind !== "selfCheck";
				return (
					<Fragment key={row.key}>
						<DayLine at={row.at} above={rows[index - 1]?.at} />
						{over[index]?.map(line)}
						<TipRow
							rowKey={row.key}
							className={
								comparison && comparison.n === pointing.at ? "lit" : ""
							}
							address={comparison && `compare:${comparison.n}`}
							open={row.key === props.opened}
							testId="comparison-row"
							component="experiment-comparison-row"
							pointing={graphed ? pointed(pointing, comparison.n) : undefined}
							tip={<RowTip held={held} row={row} />}
							onOpen={() => props.onOpen(row)}
						>
							{comparison ? (
								<ComparisonCells held={held} comparison={comparison} />
							) : (
								<EmptyCells />
							)}
							<DecisionCell decision={decision} />
							<span className="c-note">
								{comparison && unusualOf(comparison)}
							</span>
						</TipRow>
					</Fragment>
				);
			})}
			{over.at(-1)?.map(line)}
			<EarlierDecisions held={held} experiment={props.experiment} />
		</div>
	);
}

/** A guardrail breached shows; otherwise no colour: no comparison is better or worse as a whole (criterion-verdicts#D1). */
export const toneOf = ({ numbers }: Comparison): string =>
	numbers?.evidence.some((each) => each.guardrail === "breached")
		? "breached"
		: "look";

/** What most comparisons need not say. */
const unusualOf = (comparison: Comparison): string => {
	const { failed, again } = comparison;
	const on = casesOutOf(comparison);
	const agree =
		comparison.kind === "selfCheck" && comparison.numbers?.consistency;
	return [
		// a self-check's figure is not a step: how often a pair read both ways round got the same pick (I15)
		agree && `${sharePercent(agree.count / agree.of)}% consistent`,
		// a single grader's self-check: the same replies graded again by fresh judges, how often within one
		...(comparison.kind === "selfCheck"
			? (comparison.retest ?? [])
					.filter((each) => each.of > 0)
					.map(
						(each) =>
							`${each.criterion} ${sharePercent(each.withinOne / each.of)}% within one again`,
					)
			: []),
		comparison.verdict?.state === "unmeasured" && "not measured",
		on,
		failed.a + failed.b > 0 && `${failed.a + failed.b} failed`,
		comparison.leftOut &&
			`${comparison.leftOut.a + comparison.leftOut.b} left out`,
		again && "judged again",
		// "8 of 9 fresh cases" says it already
		comparison.fresh && !(on && comparison.casesFresh) && "fresh samples",
	]
		.filter(Boolean)
		.join(", ");
};

function ComparisonCells(props: {
	held: ExperimentComparisons;
	comparison: Comparison;
}) {
	const { held, comparison } = props;
	const { n, at, a, b, kind, numbers, judges } = comparison;
	return (
		<>
			<span className="c-id">{n}</span>
			<span className="c-of">
				{numberOf(held, a)} vs{" "}
				{kind === "selfCheck" ? "itself" : numberOf(held, b)}
			</span>
			<span
				className={`c-verdict ${numbers ? `evidence ${toneOf(comparison)}` : comparison.stopped ? "stopped" : "running"}`}
				title={numbers?.evidenceLine}
			>
				{!numbers
					? unfinishedWord(comparison)
					: kind === "selfCheck"
						? "self-check"
						: `${kind === "look" ? "pilot, " : ""}${numbers.evidenceLine}`}
			</span>
			<span className="c-pairs">{numbers && `${numbers.cases} cases`}</span>
			<span
				className="c-judges"
				title={comparison.imported && importedWords(comparison.imported)}
			>
				{numbers ? (
					judgesWordOf(comparison)
				) : (
					<span title={`since ${momentOf(at).time}`}>
						{judges.count}/{judges.of}
					</span>
				)}
			</span>
		</>
	);
}

/** A decision with no comparison keeps every column, so its decision sits where the others' do (v1-F22). */
const EmptyCells = () => (
	<>
		<span className="c-id" />
		<span className="c-of" />
		<span className="c-verdict" />
		<span className="c-pairs" />
		<span className="c-judges" />
	</>
);

/** Who judged it, in a word or two; whole on the tip. */
export const shortJudge = (judged: string): string =>
	recordedWords(judged)
		.replace(/^marked by (\S+?), not through a blind file$/, "not blind · $1")
		.replace(/ judges?, blind, and human/, " + human")
		.replace(", blind", "")
		.replace("being judged", "judging");

/** `keep? human`, `dropped agent`: what was decided, and by whom. */
export function DecisionCell(props: { decision: VersionDecision | undefined }) {
	const { decision } = props;
	if (!decision) return <span className="c-did" />;
	const { kind, waits, humanWords } = decision;
	return (
		<span
			className={`c-did ${waits ? "waits" : kind.replace(" ", "-")}`}
			data-testid="decision"
		>
			{waits && <Waits />}
			<b title={meaningOf(decision)}>{decidedWord(decision)}</b>{" "}
			<i>{waits || humanWords ? "human" : "agent"}</i>
		</span>
	);
}

/** What a decision does, in plain words. */
export const meaningOf = ({ kind, waits }: VersionDecision): string =>
	waits
		? SAYS.waits
		: { keep: SAYS.keep, drop: SAYS.drop, "go on": SAYS.continue }[kind];

/** Whose samples failed, and what that is. */
const failedOf = (held: ExperimentComparisons, { failed, a, b }: Comparison) =>
	failed.a + failed.b > 0 && (
		<p className="f">
			failed: {failed.a} of {numberOf(held, a)}, {failed.b} of{" "}
			{numberOf(held, b)}. {SAYS.failed}
		</p>
	);

/** The two in words, which criteria moved, and why it was decided so. */
export function RowTip(props: {
	held: ExperimentComparisons;
	row: ComparisonRow;
}) {
	const { held, row } = props;
	const { comparison, decision } = row;
	const named = (key: string) => (
		<p>
			<code>{numberOf(held, key)}</code>{" "}
			{key === ORIGINAL ? "the request as recorded" : nameOf(held, key)}
		</p>
	);
	const numbers =
		comparison?.kind === "selfCheck" ? undefined : comparison?.numbers;
	return (
		<>
			{named(comparison?.a ?? decision?.version ?? "")}
			{comparison &&
				(comparison.kind === "selfCheck" ? (
					<p>self-check: the judge against itself</p>
				) : (
					named(comparison.b)
				))}
			<p className="f">
				{momentWordsOf(row.at)}
				{[
					comparison &&
						(comparison.numbers
							? judgesOf(comparison)
							: progressOf(comparison)),
					comparison?.fresh && "fresh samples",
				]
					.filter(Boolean)
					.map((each) => `, ${each}`)
					.join("")}
			</p>
			{numbers && comparison && (
				<EvidenceLead
					evidence={numbers.evidence}
					targets={targetsOf(held, comparison)}
				/>
			)}
			{decision && (
				<p>
					<b>{decidedWord(decision)}</b> {meaningOf(decision)} “
					{decision.humanWords ?? decision.words}”
				</p>
			)}
			{comparison && failedOf(held, comparison)}
			{comparison && <Earlier comparison={comparison} />}
		</>
	);
}

/** Decisions taken before there were comparisons, and that none stands for: said once, and where to read them. */
function EarlierDecisions(props: {
	held: ExperimentComparisons;
	experiment: string;
}) {
	const earlier = earlierDecisionsOf(props.held);
	return earlier.length ? (
		<p className="cp-none" data-testid="earlier-decisions">
			<span
				title={`taken before there were comparisons, in ${props.experiment}'s records: your agent shows them when you ask`}
			>
				{countOf(earlier.length, "earlier decision")}
			</span>
		</p>
	) : null;
}

/** How its comparisons ended, beside the tabs; looks apart, and no check of the judge. */
/** What the tallies filter the list by: pilots, or a guardrail breached on some criterion. */
export type Found = "breached" | "look";
export const isFound = (comparison: Comparison | undefined, found: Found) =>
	!!comparison?.numbers &&
	(found === "look"
		? comparison.kind === "look"
		: toneOf(comparison) === "breached");

export function Tally(props: {
	held: ExperimentComparisons;
	chosen: Found | undefined;
	onChoose: (found: Found | undefined) => void;
}) {
	const press = (found: Found) =>
		props.onChoose(props.chosen === found ? undefined : found);
	const finished = props.held.comparisons.filter(
		(each) => each.numbers && each.kind !== "selfCheck",
	);
	const looks = finished.filter((each) => each.kind === "look").length;
	const breached = finished.filter((each) => isFound(each, "breached")).length;
	return (
		<span className="cp-tally">
			{breached > 0 && (
				<button
					type="button"
					className="cp-verdict breached"
					aria-pressed={props.chosen === "breached"}
					onClick={() => press("breached")}
				>
					{breached} guardrail breached
				</button>
			)}
			{looks > 0 && (
				<button
					type="button"
					className="cp-verdict look"
					aria-pressed={props.chosen === "look"}
					onClick={() => press("look")}
				>
					{countOf(looks, "pilot")}
				</button>
			)}
		</span>
	);
}
