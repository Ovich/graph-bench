// What a comparison says, question by question: the result in a word, the cases that got worse, stayed the same or got
// better, the score and its confidence interval; a number opens the cases behind it. Every question is there from the first
// replay on: the numbers count up, the rest waits until all its answers are in. What you finally see comes first, then what
// is being improved, then what must not get worse.
import {
	type ComparisonDetail,
	type CriterionVerdict,
	casesByWay,
	type ExperimentState,
	type Way,
} from "@graph-bench/contracts";
import type { ReactNode } from "react";
import { DataGrid, type GridColumn, type GridGroup } from "../lib/data-grid";
import { type CaseOrder, sameFilter } from "./case-filters";
import type { CaseChoice } from "./case-list";
import { CriterionName, identifierOf } from "./criterion-name";
import { IntervalGraph, IntervalTip } from "./interval-graph";
import { isWhole, questionsOf, verdictsOf } from "./questions";
import { resultDetailsOf } from "./result-details";
import { finalStepOf, isAskedAt } from "./steps";
import { figureOf, resultOf } from "./verdict-figures";

/** The questions in their groups; a lone group of those improved needs no name. */
export function groupsOf(
	verdicts: readonly CriterionVerdict[],
	experiment: Pick<ExperimentState, "workOn" | "final">,
	firstAsked: readonly string[] = [],
): GridGroup<CriterionVerdict>[] {
	const final = finalStepOf(experiment);
	const isFinal = (each: CriterionVerdict) => isAskedAt(final, each);
	const isFirst = ({ reading }: CriterionVerdict) =>
		firstAsked.includes(reading);
	const part = (holds: (each: CriterionVerdict) => boolean) =>
		verdicts.filter((each) => !isFirst(each) && holds(each));
	const first = verdicts.filter(isFirst);
	const seen = part(isFinal);
	const improved = part((each) => !isFinal(each) && !each.guardrail);
	const guarded = part((each) => !isFinal(each) && Boolean(each.guardrail));
	return [
		...(seen.length ? [{ name: "What you see", rows: seen }] : []),
		...(improved.length
			? [{ ...(seen.length ? { name: "To improve" } : {}), rows: improved }]
			: []),
		...(guarded.length ? [{ name: "Must not get worse", rows: guarded }] : []),
		...(first.length ? [{ name: "As first asked", rows: first }] : []),
	];
}

/** A number of a question's result, which opens the cases behind it; pressed again, every case. */
function Count(props: {
	way: Way;
	verdict: CriterionVerdict;
	detail: ComparisonDetail;
	choice: CaseChoice;
	onShow: () => void;
}) {
	const { way, verdict, detail, choice } = props;
	const on = verdict.reading;
	const went = casesByWay(detail.cases, on);
	const count = went[way].length;
	if (!went.better.length && !went.same.length && !went.worse.length)
		return null;
	if (!count) return <span className="xp-zero">0</span>;
	const filter = { went: way, on };
	const isShown = sameFilter(choice.filter, filter);
	const told =
		way === "worse" &&
		verdict.failsNow
			?.map((each) => `${each.case}: passed ${each.before}, now ${each.now}`)
			.join("\n");
	return (
		<button
			type="button"
			className={`xp-count${way === "same" || !isWhole(verdict) ? " xp-faint" : told ? " xp-err" : ""}`}
			aria-pressed={isShown}
			aria-label={`${identifierOf(on)}: ${count} ${way}`}
			title={told || undefined}
			onClick={() => {
				if (isShown) return choice.onFilter({ all: true });
				choice.onFilter(filter, worstFirst(on));
				props.onShow();
			}}
		>
			{count}
		</button>
	);
}

const worstFirst = (reading: string): CaseOrder => ({
	by: { delta: reading },
	lowestFirst: true,
});

function columnsOf({
	detail,
	choice,
	onShow,
}: GridProps): GridColumn<CriterionVerdict>[] {
	const { judges, cases, comparison, a, b } = detail;
	const questions = questionsOf(detail);
	/** Nothing of it before all its answers are in: half of them read as a result is worse than none. */
	const whole =
		(cell: (verdict: CriterionVerdict) => ReactNode) =>
		(verdict: CriterionVerdict) =>
			isWhole(verdict) && cell(verdict);
	const countOf = (way: Way) => (verdict: CriterionVerdict) => (
		<Count {...{ way, verdict, detail, choice, onShow }} />
	);
	return [
		{
			key: "criterion",
			head: "Criterion",
			isKey: true,
			givesWay: 2,
			least: 96,
			cell: ({ reading }) => (
				<CriterionName name={reading} asked={questions.get(reading)} />
			),
		},
		{
			key: "result",
			head: "Result",
			room: 92,
			cell: whole((verdict) => {
				const { word, mark, tone } = resultOf(verdict);
				return (
					<span
						className={tone === "plain" ? "xp-faint" : `xp-${tone}`}
						title={resultDetailsOf(
							verdict,
							judges?.[verdict.reading],
							comparison?.beside,
							detail.couldHide?.[verdict.reading],
						).join("\n")}
					>
						{tone === "plain" ? word : `${mark} ${word}`}
					</span>
				);
			}),
		},
		// as the graph reads: worse on the left
		{
			key: "worse",
			head: "Worse",
			title: "cases that got worse",
			holds: "num",
			cell: countOf("worse"),
		},
		{
			key: "same",
			head: "Same",
			holds: "num",
			cell: countOf("same"),
		},
		{
			key: "better",
			head: "Better",
			title: "cases that got better",
			holds: "num",
			cell: countOf("better"),
		},
		{
			key: "score",
			head: "Score",
			title: "how often it is preferred, or the difference in grade",
			holds: "num",
			room: 58,
			cell: whole(figureOf),
		},
		{
			key: "interval",
			head: "Confidence interval",
			// the graph shrinks before a name is cut
			givesWay: 1,
			least: 100,
			room: 140,
			cell: whole((verdict) => (
				<IntervalGraph
					verdict={verdict}
					says={<IntervalTip verdict={verdict} cases={cases} a={a} b={b} />}
					onCases={() => {
						choice.onFilter({ all: true }, worstFirst(verdict.reading));
						onShow();
					}}
				/>
			)),
		},
	];
}

interface GridProps {
	detail: ComparisonDetail;
	/** Which cases are listed under it. */
	choice: CaseChoice;
	/** The cases were chosen from here: they are brought into view. */
	onShow: () => void;
}

export const CriterionGrid = (props: GridProps) => (
	<DataGrid
		component="CriterionGrid"
		label="results by question"
		columns={columnsOf(props)}
		groups={groupsOf(
			verdictsOf(props.detail),
			props.detail.experiment,
			props.detail.firstAsked,
		)}
		keyOf={({ reading }) => reading}
	/>
);
