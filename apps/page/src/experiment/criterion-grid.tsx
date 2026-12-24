// What a comparison says, question by question: the result in a word, the cases that got worse, stayed the same or got
// better, the score and its confidence interval; a number opens the cases behind it. Every question is there from the first
// replay on: the numbers count up, the rest is of the cases in. What you finally see comes first, then what
// is being improved, then what must not get worse. Where the panel has less room than the grid whole needs (1536 wide: 610
// px, 574 with a pair open), the interval's words stand under the score over a small graph, and a name goes over lines at
// its pieces; with still less, a name's number stands for it; with the least, the small graph goes without its header
// (D2-9): nothing cut, nothing sideways (T46).
import {
	type ComparisonDetail,
	type ComparisonState,
	type CriterionVerdict,
	casesByWay,
	hasResult,
	TO_JUDGE,
	type Way,
} from "@graph-bench/contracts";
import { type ReactNode, useState } from "react";
import { useWidth } from "../lib/clock";
import { DataGrid, type GridColumn } from "../lib/data-grid";
import { type CaseOrder, countedOf, sameFilter } from "./case-filters";
import type { CaseChoice } from "./case-list";
import { CriterionName, identifierOf, pieceWidthOf } from "./criterion-name";
import { IntervalGraph, IntervalPlot, IntervalTip } from "./interval-graph";
import { groupsOf, numbersOf, questionsOf, verdictsOf } from "./questions";
import { resultDetailsOf } from "./result-details";
import {
	besideWordsOf,
	figureOf,
	intervalWordsOf,
	resultOf,
	scoreToldOf,
} from "./verdict-figures";

/** `3/3` as people read it: `3 of 3 replays`. */
const ofWords = (told: string) =>
	told.replace(/^(\d+)\/(\d+)$/, "$1 of $2 replays");

/** A number of a question's result, conversations or, while too few are counted, replays (runs-cases-waves#D5): it opens
 * the cases behind it; pressed again, every case. */
function Count(props: {
	way: Way;
	verdict: CriterionVerdict;
	detail: ComparisonDetail;
	choice: CaseChoice;
	onShow: () => void;
}) {
	const { way, verdict, detail, choice } = props;
	const on = verdict.reading;
	const { replays } = verdict;
	const went = casesByWay(countedOf(detail.cases), on);
	const counts = replays ?? {
		better: went.better.length,
		same: went.same.length,
		worse: went.worse.length,
	};
	const count = counts[way];
	if (!counts.better && !counts.same && !counts.worse) return null;
	if (!count) return <span className="xp-zero">0</span>;
	const filter = replays ? { replayWent: way, on } : { went: way, on };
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
			className={`xp-count${way === "same" || !hasResult(verdict) ? " xp-faint" : told ? " xp-err" : ""}`}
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

/** What a question reads against another version it was judged beside, where that is another word than against the original. */
export function besideOf(
	verdict: CriterionVerdict,
	beside: ComparisonState["beside"],
): string | undefined {
	const than = beside?.verdicts.find(
		({ reading }) => reading === verdict.reading,
	);
	if (!beside || !than || !hasResult(verdict) || !hasResult(than))
		return undefined;
	// replays counted are no word to set beside another
	if (verdict.replays || than.replays) return undefined;
	return besideWordsOf(
		resultOf(verdict).word,
		resultOf(than).word,
		beside.version,
	);
}

/** How the grid stands in its room: whole; narrow, the interval's words under the score and a name over lines; numbered,
 * besides, a name's number in its place; tightest, besides, the small graph without its header (D2-9: it stays in the
 * others). */
type Form = "whole" | "narrow" | "numbered" | "tightest";
const FORMS: readonly Form[] = ["whole", "narrow", "numbered", "tightest"];

/** A name's number before it and its cell's room around it. */
const NAME_AROUND = 34;
/** The widest a result says: its column holds room for it throughout. */
const WIDEST_RESULT = "88 better, 88 worse";
/** The score's column in the narrow form, the interval's words under it. */
const SCORE_WITH_INTERVAL = 84;
/** The widest interval the narrow form says under the score: its cell holds room for it before any is there. */
const WIDEST_INTERVAL = "−100 to +100";
/** The "≠" mark's cell: its 18 px button and a mark cell's 5 px padding on each side. */
const BESIDE_MARK = 28;
/** The small graph of the narrow form: the interval and no difference, read at a glance. */
const SMALL_GRAPH = 52;

export function criterionColumnsOf(
	{ detail, choice, onShow, onBeside }: GridProps,
	form: Form,
): GridColumn<CriterionVerdict>[] {
	const isNarrow = form !== "whole";
	const { judges, cases, comparison, a, b } = detail;
	const questions = questionsOf(detail);
	const numberOf = numbersOf(detail.experiment.rubric.criteria);
	/** Nothing of it before an answer is in. */
	const withResult =
		(cell: (verdict: CriterionVerdict) => ReactNode) =>
		(verdict: CriterionVerdict) =>
			hasResult(verdict) && cell(verdict);
	const countOf = (way: Way) => (verdict: CriterionVerdict) => (
		<Count {...{ way, verdict, detail, choice, onShow }} />
	);
	/** Too few conversations have replays counted, and no score (runs-cases-waves#D5); the original has none against itself. */
	const isItself = a === b;
	const scored =
		(cell: (verdict: CriterionVerdict) => ReactNode) =>
		(verdict: CriterionVerdict) =>
			!isItself && !verdict.replays && withResult(cell)(verdict);
	const resultCell = withResult((verdict) => {
		const { word, mark, tone } = resultOf(verdict);
		return (
			<span
				className={tone === "plain" ? "xp-faint" : `xp-${tone}`}
				title={[
					...(verdict.noVerdict ? [verdict.noVerdict] : []),
					...resultDetailsOf(
						verdict,
						judges?.[verdict.reading],
						comparison?.beside,
						detail.couldHide?.[verdict.reading],
					),
				].join("\n")}
			>
				{[mark, word].filter(Boolean).join(" ")}
			</span>
		);
	});
	return [
		{
			key: "criterion",
			head: "Criterion",
			isKey: true,
			stays: true,
			// never cut: a name is read whole on its line; narrow, over lines at its pieces, giving way before any number
			...(form === "narrow" && {
				givesWay: 1,
				isTwoLines: true,
				least:
					Math.max(
						...verdictsOf(detail).map(({ reading }) => pieceWidthOf(reading)),
					) + NAME_AROUND,
			}),
			cell: ({ reading }) => (
				<CriterionName
					name={reading}
					asked={questions.get(reading)}
					n={numberOf(reading)}
					isBreakable={form === "narrow"}
					numberIs={
						form === "numbered" || form === "tightest" ? "alone" : "before"
					}
				/>
			),
		},
		{
			key: "result",
			head: "Result",
			room: 116,
			// SH3-10, V6-1: one not judged yet in the CLI's word. Its cell holds room for the widest it says from the first
			// replay on, so that nothing beside it moves as it changes
			cell: (verdict) =>
				!isItself && (
					<span className="xp-room" data-room={WIDEST_RESULT}>
						{verdict.standing === "not judged yet" ? (
							<span className="xp-faint">{TO_JUDGE}</span>
						) : (
							resultCell(verdict)
						)}
					</span>
				),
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
			title: `A change from −100 to +100, 0 none: how much more often judges prefer this version than not, or its difference in grade or pass rate over how far it can move${isNarrow ? ". Under it, its confidence interval" : ""}`,
			holds: "num",
			// narrow, room for the widest interval, `−100 to +100`, before any is there
			room: isNarrow ? SCORE_WITH_INTERVAL : 58,
			cell: isNarrow
				? (verdict) => (
						// its room held from the first replay on, whatever the font: nothing beside it moves once it is said
						<small className="xp-room" data-room={WIDEST_INTERVAL}>
							{scored(() => (
								<span
									className="xp-score-interval"
									title={`${scoreToldOf(verdict, a, b)}\nConfidence interval: ${intervalWordsOf(verdict)}`}
								>
									<span>{figureOf(verdict)}</span>
									<small>{intervalWordsOf(verdict)}</small>
								</span>
							))(verdict)}
						</small>
					)
				: scored((verdict) => (
						<span title={scoreToldOf(verdict, a, b)}>{figureOf(verdict)}</span>
					)),
		},
		{
			key: "interval",
			// D2-9: its header stays but in the tightest form, over two lines above the small graph
			...(form !== "tightest" && { head: "Confidence interval" }),
			...(isNarrow
				? // a mark's padding, the header over two lines taking the least room it can
					{ width: SMALL_GRAPH, holds: "mark" as const }
				: {
						// the graph shrinks before a name is cut
						givesWay: 1,
						least: 100,
						room: 140,
					}),
			cell: (verdict) =>
				isItself ? (
					verdict.spread && <IntervalPlot verdict={verdict} isBandAlone />
				) : verdict.replays ? (
					// under six conversations the axis alone, as in the list (runs-cases-waves#D5)
					<IntervalPlot verdict={verdict} />
				) : (
					scored(() => (
						<IntervalGraph
							verdict={verdict}
							says={
								<IntervalTip
									verdict={verdict}
									cases={countedOf(cases)}
									a={a}
									b={b}
								/>
							}
							onCases={() => {
								choice.onFilter({ all: true }, worstFirst(verdict.reading));
								onShow();
							}}
						/>
					))(verdict)
				),
		},
		{
			key: "beside",
			// D2-9: the button's room and the mark cell's padding: never cut
			holds: "mark",
			width: BESIDE_MARK,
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
	/** The same version read against another it was judged beside. */
	onBeside?: () => void;
}

export function CriterionGrid(props: GridProps) {
	const { ref, width } = useWidth<HTMLDivElement>();
	// the least each form is read in, as the grid measured it, for these names: the first form that fits stands; one not
	// measured yet is drawn to be (before the page is painted)
	const names = verdictsOf(props.detail)
		.map(({ reading }) => reading)
		.join("\n");
	const [least, setLeast] = useState<{
		names: string;
		of: Partial<Record<Form, number>>;
	}>({ names, of: {} });
	const measured = least.names === names ? least.of : {};
	const form =
		FORMS.find((each) => {
			const need = measured[each];
			return need === undefined || width === 0 || need <= width + 1;
		}) ?? "tightest";
	return (
		<div ref={ref} className={`xp-results ${form}`}>
			<DataGrid
				component="CriterionGrid"
				label="results by question"
				onLeast={(need) => {
					if (measured[form] !== need)
						setLeast({ names, of: { ...measured, [form]: need } });
				}}
				columns={criterionColumnsOf(props, form)}
				groups={groupsOf(
					verdictsOf(props.detail),
					props.detail.experiment,
					({ reading }) => props.detail.firstAsked?.includes(reading) ?? false,
				)}
				keyOf={({ reading }) => reading}
			/>
		</div>
	);
}
