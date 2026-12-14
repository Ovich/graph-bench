// The comparisons of an experiment, newest first, a line each: what against what, what it found and how sure, what was
// decided. A decision that stands on no comparison has a line of its own; a rubric that changed stands between two.
import {
	type Comparison,
	type ExperimentComparisons,
	type GradeStep,
	NO_OTHER_JUDGE,
	type Rubric,
	sharePercent,
	signedGrade,
	type VersionDecision,
} from "@graph-bench/contracts";
import { Fragment } from "react";
import { countOf, dollarsOf } from "../../lib/amount-words";
import { Explained } from "../../lib/explained";
import type { IdeaRow } from "../idea-rows";
import { isBeingJudgedByHuman, leftToJudge } from "./blind-judging";
import { Earlier } from "./comparison-words";
import {
	type ComparisonRow,
	decisionOf,
	judgedByKeyOf,
	judgesOf,
	nameOf,
	ORIGINAL,
	progressOf,
	versionOfRow,
} from "./comparisons-reading";
import { type Pointing, pointed } from "./steps-graph";
import { DayLine, RowTime, TipRow } from "./tip-row";
import { numberOf, VersionNumber } from "./version-name";

export function ComparisonsList(props: {
	held: ExperimentComparisons;
	rows: ComparisonRow[];
	versions: IdeaRow[];
	opened?: string;
	pointing: Pointing;
	onOpen: (row: ComparisonRow) => void;
	onRubric: (n: number) => void;
}) {
	const { held, rows, pointing } = props;
	if (rows.length === 0) return <p className="cp-none">None yet.</p>;
	return (
		<div className="cp-list comparisons" data-testid="comparisons">
			{rows.map((row, index) => {
				const { comparison, decision } = row;
				const graphed = comparison?.numbers && comparison.kind !== "same";
				return (
					<Fragment key={row.key}>
						<DayLine at={row.at} above={rows[index - 1]?.at} />
						<RubricLine
							held={held}
							rows={rows}
							index={index}
							onRubric={props.onRubric}
						/>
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
						</TipRow>
					</Fragment>
				);
			})}
			{held.comparisons.length === 0 && (
				<Unexplained held={held} versions={props.versions} />
			)}
		</div>
	);
}

/** `+0.8`, behind ≈ where that may be nothing. */
export const differenceOf = (step: GradeStep | undefined): string =>
	step ? `${step.clear ? "" : "≈ "}${signedGrade(step.value)}` : "";
/** The colour of what it found: a look and a check of the judge have none. */
export const toneOf = ({ kind, numbers }: Comparison): string =>
	kind === "full" && numbers ? numbers.verdict.replace(" ", "-") : "look";
export const judgesWordOf = ({ judges, human }: Comparison): string =>
	human?.found ? `${judges.of} + human` : countOf(judges.of, "judge");

const LEANS: Record<string, string> = {
	"leans better": "better",
	"leans worse": "worse",
};

function ComparisonCells(props: {
	held: ExperimentComparisons;
	comparison: Comparison;
}) {
	const { held, comparison } = props;
	const { n, at, a, b, kind, numbers, judges, casesShared } = comparison;
	const byHuman = isBeingJudgedByHuman(comparison);
	const tone = numbers ? toneOf(comparison) : "running";
	const share = numbers?.share;
	const pairs = numbers?.pairs;
	return (
		<>
			<span className="c-id">
				<i>compare:</i>
				{n}
			</span>
			<RowTime at={at} />
			<span className="c-of">
				<VersionNumber held={held} of={a} /> vs{" "}
				{kind === "same" ? "itself" : <VersionNumber held={held} of={b} />}
			</span>
			<span className={`c-verdict ${tone}`}>
				{byHuman
					? leftToJudge(comparison)
						? `you: ${leftToJudge(comparison)} left`
						: "you: finish"
					: !numbers
						? "judging"
						: kind === "same"
							? "same pick"
							: kind === "look"
								? `look, ${LEANS[numbers.found] ?? "even"}`
								: numbers.verdict}
			</span>
			<span className={`c-diff ${tone}`}>
				{kind !== "same"
					? differenceOf(numbers?.grades)
					: numbers?.ordersAgree &&
						`${sharePercent(numbers.ordersAgree.count / numbers.ordersAgree.of)}%`}
			</span>
			<span className="c-share">
				{kind !== "same" && share && (
					<>
						{sharePercent(share.value)}%{" "}
						<i>
							({sharePercent(share.low)}–{sharePercent(share.high)})
						</i>
					</>
				)}
			</span>
			<span className="c-pairs">
				{pairs && `${pairs.won + pairs.lost + pairs.tied} pairs`}
			</span>
			<span className="c-judges">
				{byHuman
					? ""
					: numbers
						? judgesWordOf(comparison)
						: `${judges.count}/${countOf(judges.of, "judge")}`}
			</span>
			<span className="c-tag">
				{numbers && casesShared > numbers.cases
					? `${numbers.cases}/${casesShared} cases`
					: comparison.again
						? "again"
						: comparison.fresh
							? "new answers"
							: ""}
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
			<RowTime at={row.at} />
			<span className="c-of">
				<VersionNumber held={held} of={version} />
			</span>
			<span className="c-known">{shortJudge(judged)}</span>
		</>
	);
}
/** Who judged it, in a word or two; whole on the tip. */
export const shortJudge = (judged: string): string =>
	judged === NO_OTHER_JUDGE
		? "no judge"
		: judged
				.replace(
					/^marked by (\S+?), not through a blind file$/,
					"$1, not blind",
				)
				.replace(/ judges?, blind, and human/, " + human")
				.replace(", blind", "")
				.replace("being judged", "judging");

const ASKED = { keep: "keep?", drop: "drop?", "go on": "go on?" } as const;
const DONE = { keep: "kept", drop: "dropped", "go on": "go on" } as const;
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
			<b>{(waits ? ASKED : DONE)[kind]}</b>{" "}
			<i>{waits || humanWords ? "human" : "agent"}</i>
		</span>
	);
}

/** The two in words, which criteria moved, and why it was decided so. */
function RowTip(props: { held: ExperimentComparisons; row: ComparisonRow }) {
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
			{comparison && numbers && (
				<p>
					by case {sharePercent(numbers.share.value)}% of the picks for{" "}
					{numberOf(held, comparison.a)}, somewhere between{" "}
					{sharePercent(numbers.share.low)} and{" "}
					{sharePercent(numbers.share.high)}%; 50 is no difference
				</p>
			)}
			{named(comparison?.a ?? decision?.version ?? "")}
			{comparison &&
				(comparison.kind === "same" ? (
					<p>against itself, to check the judge</p>
				) : (
					named(comparison.b)
				))}
			{comparison && !comparison.numbers && (
				<p className="f">{progressOf(comparison)}</p>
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
			{decision && <p>“{decision.humanWords ?? decision.words}”</p>}
			{comparison && numbers && <p className="f">{judgesOf(comparison)}</p>}
			{comparison && <Earlier comparison={comparison} />}
		</>
	);
}

/** Where the rubric changed: what the rows above it are judged by, and not those below. */
function RubricLine(props: {
	held: ExperimentComparisons;
	rows: ComparisonRow[];
	index: number;
	onRubric: (n: number) => void;
}) {
	const { held, rows, index } = props;
	const below = rows[index]?.comparison?.rubric;
	const above = rows.slice(0, index).findLast((row) => row.comparison)
		?.comparison?.rubric;
	const rubric =
		below && above && below !== above
			? held.rubrics.find((each) => each.n === above)
			: undefined;
	return rubric ? (
		<p className="day-line rubric" data-testid="rubric-line">
			<Explained
				says={
					<>
						{rubric.why && <p>The agent: “{rubric.why}”</p>}
						{rubric.humanWords && <p>The human: “{rubric.humanWords}”</p>}
						Grades above and below this line are never set against each other.
					</>
				}
				onPress={() => props.onRubric(rubric.n)}
			>
				rubric {rubric.n}
			</Explained>{" "}
			<RubricChanges rubric={rubric} />{" "}
			<span>{rubric.why ? "agent, agreed by human" : "human"}</span>
		</p>
	) : null;
}
export const RubricChanges = ({ rubric }: { rubric: Omit<Rubric, "n"> }) => (
	<>
		{rubric.changes?.reworded.map((name) => (
			<span key={name}>reworded: {name}</span>
		))}
		{rubric.changes?.added.map((name) => (
			<span key={name} className="better">
				+ {name}
			</span>
		))}
		{rubric.changes?.dropped.map((name) => (
			<span key={name} className="worse">
				− {name}
			</span>
		))}
	</>
);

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
			{countOf(tries, "try", "tries")} of these, under{" "}
			{countOf(rows.length, "name")}, {dollarsOf(cost)}: what they were for is
			not on record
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
						{count} {verdict}
					</span>
				) : null;
			})}
			{looks > 0 && (
				<span className="cp-verdict look">
					{looks} {looks === 1 ? "look" : "looks"}
				</span>
			)}
		</span>
	);
}
