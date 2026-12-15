// The comparisons of an experiment, newest first, a line each: what against what, what it found and how sure, what was
// decided. A decision that stands on no comparison has a line of its own; a rubric that changed stands between two.
import {
	type Comparison,
	type ExperimentComparisons,
	FINDING_WORDS,
	type Rubric,
	recordedWords,
	sharePercent,
	signedGrade,
	type VersionDecision,
} from "@graph-bench/contracts";
import { Fragment } from "react";
import { countOf, dollarsOf } from "../../lib/amount-words";
import { momentOf, momentWordsOf } from "../../lib/local-time";
import type { IdeaRow } from "../idea-rows";
import { isBeingJudgedByHuman, leftToJudge } from "./blind-judging";
import { Delta, decidedWord, Earlier, Picks } from "./comparison-words";
import {
	type ComparisonRow,
	decisionOf,
	judgedByKeyOf,
	judgesOf,
	judgesWordOf,
	nameOf,
	ORIGINAL,
	progressOf,
	rowOfVersion,
	versionOfRow,
} from "./comparisons-reading";
import { RubricLine, rubricsOver, type Unfolded } from "./rubric-line";
import { SAYS } from "./says";
import { type Pointing, pointed } from "./steps-graph";
import { DayLine, TipRow } from "./tip-row";
import { numberOf, VersionNumber } from "./version-name";

export function ComparisonsList(props: {
	held: ExperimentComparisons;
	rows: ComparisonRow[];
	versions: IdeaRow[];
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
				const graphed = comparison?.numbers && comparison.kind !== "same";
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
								<DecisionCells held={held} row={row} />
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
			{held.comparisons.length === 0 && rows.length > 0 && (
				<Unexplained held={held} versions={props.versions} />
			)}
		</div>
	);
}

/** The colour of what it found: a pilot and a check of the judge have none. */
export const toneOf = ({ kind, numbers }: Comparison): string =>
	kind === "full" && numbers ? numbers.verdict.replace(" ", "-") : "look";

/** What most comparisons need not say. */
const unusualOf = (comparison: Comparison): string => {
	const { numbers, casesShared, failed, again } = comparison;
	return [
		numbers &&
			numbers.cases < casesShared &&
			`${numbers.cases} of ${casesShared} cases`,
		failed.a + failed.b > 0 && `${failed.a + failed.b} failed`,
		comparison.leftOut &&
			`${comparison.leftOut.a + comparison.leftOut.b} left out`,
		again && "judged again",
		comparison.fresh && "fresh samples",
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
	const byHuman = isBeingJudgedByHuman(comparison);
	const agree = numbers?.ordersAgree;
	return (
		<>
			<span className="c-id">{n}</span>
			<span className="c-of">
				<VersionNumber held={held} of={a} /> vs{" "}
				{kind === "same" ? "itself" : <VersionNumber held={held} of={b} />}
			</span>
			<span className={`c-verdict ${numbers ? toneOf(comparison) : "running"}`}>
				{byHuman
					? leftToJudge(comparison)
						? `you: ${leftToJudge(comparison)} left`
						: "you: finish"
					: !numbers
						? "judging"
						: kind === "same"
							? "self-agreement"
							: kind === "look"
								? `pilot, ${FINDING_WORDS[numbers.found].replace("leans ", "")}`
								: FINDING_WORDS[numbers.found]}
			</span>
			<span className="c-diff">
				{kind !== "same" ? (
					<Delta step={numbers?.grades} verdict={numbers?.verdict} />
				) : (
					agree && `${sharePercent(agree.count / agree.of)}%`
				)}
			</span>
			<span className="c-share">
				{kind !== "same" && numbers?.share && (
					<>
						{sharePercent(numbers.share.value)}%{" "}
						<i>
							({sharePercent(numbers.share.low)}–
							{sharePercent(numbers.share.high)})
						</i>
					</>
				)}
			</span>
			<span className="c-pairs">
				{numbers &&
					kind !== "same" &&
					`${numbers.pairs.won + numbers.pairs.lost + numbers.pairs.tied} pairs`}
			</span>
			<span className="c-judges">
				{byHuman ? (
					""
				) : numbers ? (
					judgesWordOf(comparison)
				) : (
					<>
						{judges.count}/{judges.of}
						<i> since {momentOf(at).time}</i>
					</>
				)}
			</span>
		</>
	);
}

/** A decision on a version nobody compared: which, and who is known to have judged it. */
function DecisionCells(props: {
	held: ExperimentComparisons;
	row: ComparisonRow;
}) {
	const { held, row } = props;
	const version = row.decision?.version ?? "";
	const judged = judgedByKeyOf(held, version) ?? "";
	return (
		<>
			<span className="c-of">
				<VersionNumber held={held} of={version} />
			</span>
			<span className="c-known" title={judged}>
				{shortJudge(judged)}
			</span>
		</>
	);
}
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
	const numbers = comparison?.kind === "same" ? undefined : comparison?.numbers;
	return (
		<>
			{named(comparison?.a ?? decision?.version ?? "")}
			{comparison &&
				(comparison.kind === "same" ? (
					<p>against itself, to check the judge</p>
				) : (
					named(comparison.b)
				))}
			<p className="f">
				{momentWordsOf(row.at)}
				{comparison &&
					`, ${comparison.numbers ? judgesOf(comparison) : progressOf(comparison)}`}
				{comparison?.fresh && ", fresh samples"}
			</p>
			{numbers && (
				<p>
					win rate {sharePercent(numbers.share.value)}%, 95% CI{" "}
					{sharePercent(numbers.share.low)}–{sharePercent(numbers.share.high)};{" "}
					<Picks pairs={numbers.pairs} />
				</p>
			)}
			{numbers && (
				<p className="tip-moved">
					{numbers.criteria
						.filter((step) => step.clear)
						.map((step) => (
							<span
								key={step.name}
								className={step.value > 0 ? "better" : "worse"}
							>
								{step.name} {signedGrade(step.value)}
							</span>
						))}
				</p>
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

/** Of what was sent before decisions had to say what they rest on, the part nobody decided or judged anything on. */
function Unexplained(props: {
	held: ExperimentComparisons;
	versions: IdeaRow[];
}) {
	const { held } = props;
	const rows = props.versions.filter((row) => {
		const version = versionOfRow(held, row);
		return (
			row.idea &&
			version &&
			!version.judged &&
			decisionOf(held, version.key) === undefined
		);
	});
	if (rows.length === 0) return null;
	const tries = rows.reduce((sum, row) => sum + row.tryCount, 0);
	const cost = rows.reduce((sum, row) => sum + row.cost, 0);
	return (
		<p className="cp-none">
			{countOf(tries, "sample")} of these, under {countOf(rows.length, "name")},{" "}
			{dollarsOf(cost)}: what they were for is not on record
		</p>
	);
}

/** How its comparisons ended, beside the tabs; looks apart, and no check of the judge. */
export function Tally(props: { held: ExperimentComparisons }) {
	const finished = props.held.comparisons.filter(
		(each) => each.numbers && each.kind !== "same",
	);
	const looks = finished.filter((each) => each.kind === "look").length;
	return (
		<span className="cp-tally">
			{(["better", "worse", "not certain"] as const).map((verdict) => {
				const count = finished.filter(
					(each) => each.kind === "full" && each.numbers?.verdict === verdict,
				).length;
				return count ? (
					<span
						key={verdict}
						className={`cp-verdict ${verdict.replace(" ", "-")}`}
					>
						{count} {FINDING_WORDS[verdict]}
					</span>
				) : null;
			})}
			{looks > 0 && (
				<span className="cp-verdict look">{countOf(looks, "pilot")}</span>
			)}
		</span>
	);
}
