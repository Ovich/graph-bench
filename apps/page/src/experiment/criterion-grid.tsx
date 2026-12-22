// What a comparison says, question by question: the result in a word, the cases that got worse, stayed the same or got
// better, the score and its confidence interval; a number opens the cases behind it. Every question is there from the first
// replay on: the numbers count up, the rest waits until all its answers are in. What you finally see comes first, then what
// is being improved, then what must not get worse.
import {
	type ComparisonDetail,
	type ComparisonState,
	type CriterionVerdict,
	casesByWay,
	type Way,
} from "@graph-bench/contracts";
import type { ReactNode } from "react";
import { DataGrid, type GridColumn } from "../lib/data-grid";
import { type CaseOrder, sameFilter } from "./case-filters";
import type { CaseChoice } from "./case-list";
import { CriterionName, identifierOf } from "./criterion-name";
import { IntervalGraph, IntervalTip } from "./interval-graph";
import {
	groupsOf,
	isWhole,
	numbersOf,
	questionsOf,
	verdictsOf,
} from "./questions";
import { resultDetailsOf } from "./result-details";
import {
	besideWordsOf,
	figureOf,
	resultOf,
	scoreToldOf,
} from "./verdict-figures";

/** `3/3` as people read it: `3 of 3 replays`. */
const ofWords = (told: string) =>
	told.replace(/^(\d+)\/(\d+)$/, "$1 of $2 replays");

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
			?.map(
				(each) =>
					`${each.case}: passed in ${ofWords(each.before)} before, ${ofWords(each.now)} now`,
			)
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

/** What a question reads against the version it was built on, where that is another word than against the original. */
export function besideOf(
	verdict: CriterionVerdict,
	beside: ComparisonState["beside"],
): string | undefined {
	const than = beside?.verdicts.find(
		({ reading }) => reading === verdict.reading,
	);
	if (!beside || !than || !isWhole(verdict) || !isWhole(than)) return undefined;
	return besideWordsOf(
		resultOf(verdict).word,
		resultOf(than).word,
		beside.version,
	);
}

function columnsOf({
	detail,
	choice,
	onShow,
	onBeside,
}: GridProps): GridColumn<CriterionVerdict>[] {
	const { judges, cases, comparison, a, b } = detail;
	const questions = questionsOf(detail);
	const numberOf = numbersOf(detail.experiment.rubric.criteria);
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
			stays: true,
			// never cut: a name is read whole on its line
			cell: ({ reading }) => (
				<CriterionName
					name={reading}
					asked={questions.get(reading)}
					n={numberOf(reading)}
				/>
			),
		},
		{
			key: "result",
			head: "Result",
			room: 116,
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
						{verdict.standing === "not judged yet" ? word : `${mark} ${word}`}
					</span>
				);
			}),
		},
		// as the graph reads: worse on the left
		{
			key: "worse",
			head: "Worse",
			title: "Cases that got worse",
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
			title: "Cases that got better",
			holds: "num",
			cell: countOf("better"),
		},
		{
			key: "score",
			head: "Score",
			title:
				"A change from −100 to +100, 0 none: how much more often judges prefer this version than not, or its difference in grade or pass rate over how far it can move",
			holds: "num",
			room: 58,
			cell: whole((verdict) => (
				<span title={scoreToldOf(verdict, a, b)}>{figureOf(verdict)}</span>
			)),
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
		{
			key: "beside",
			width: 28,
			cell: (verdict) => {
				const told = besideOf(verdict, comparison?.beside);
				return (
					told && (
						<button
							type="button"
							className="xp-beside"
							title={told}
							aria-label={told}
							onClick={onBeside}
						>
							≠
						</button>
					)
				);
			},
		},
	];
}

interface GridProps {
	detail: ComparisonDetail;
	/** Which cases are listed under it. */
	choice: CaseChoice;
	/** The cases were chosen from here: they are brought into view. */
	onShow: () => void;
	/** The same version read against the one it was built on. */
	onBeside?: () => void;
}

export const CriterionGrid = (props: GridProps) => (
	<DataGrid
		component="CriterionGrid"
		label="results by question"
		columns={columnsOf(props)}
		groups={groupsOf(
			verdictsOf(props.detail),
			props.detail.experiment,
			({ reading }) => props.detail.firstAsked?.includes(reading) ?? false,
		)}
		keyOf={({ reading }) => reading}
	/>
);
