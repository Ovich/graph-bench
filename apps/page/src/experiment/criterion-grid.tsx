// What a comparison says, question by question: the result in a word, the cases that got worse, stayed the same or got
// better, the score and its confidence interval, the widest; a number opens the cases behind it. Every question is there
// from the first replay on: the numbers count up, the rest is of the cases in. What is being improved comes first, larger;
// then, under their band, what must not get worse. With less room (a pair open) all of it stands closer; with none for all of
// it, the counts and the score go first: a name is never cut, nothing goes sideways (T46).
import {
	type ComparisonDetail,
	type ComparisonState,
	type CriterionVerdict,
	hasResult,
	NOT_JUDGED,
	type OverviewVerdict,
	replaysCountedWords,
	type Way,
} from "@graph-bench/contracts";
import { type ReactNode, useState } from "react";
import { countOf as nounOf } from "../lib/amount-words";
import { useWidth } from "../lib/clock";
import { DataGrid, type GridColumn } from "../lib/data-grid";
import { sameFilter } from "./case-filters";
import type { CaseChoice } from "./case-list";
import {
	answeredByOf,
	answeredWordsOf,
	CriterionName,
	CriterionNumber,
	identifierOf,
} from "./criterion-name";
import { GradeScale } from "./grade-plot";
import { IntervalCell } from "./interval-graph";
import { IntervalHead, OnPart } from "./interval-tips";
import {
	isGradedBand,
	mainQuestionOf,
	numbersOf,
	questionGroupsOf,
	questionsOf,
	verdictsOf,
} from "./questions";
import { resultDetailsOf } from "./result-details";
import {
	besideWordsOf,
	figureOf,
	gradesOf,
	gradesWordsOf,
	isOnEarlierRubric,
	resultOf,
	scoreToldOf,
} from "./verdict-figures";
import { EarlierRubricPart } from "./verdict-parts";

/** `3/3` as people read it: `3 of 3 replays`. */
const ofWords = (told: string) =>
	told.replace(/^(\d+)\/(\d+)$/, "$1 of $2 replays");

/** A figure to come: none is counted yet, where 0 is a count. */
const ToCome = () => (
	<span className="xp-faint" title="Not judged yet">
		–
	</span>
);

const isToCome = ({ standing }: CriterionVerdict): boolean =>
	standing === "not judged yet";

/** A number of a question's result, replays, picked cases' too, so that a row adds up to those judged (runs-cases-waves#D38):
 * it opens the cases behind it; pressed again, every case. */
function Count(props: {
	way: Way;
	verdict: CriterionVerdict;
	choice: CaseChoice;
	onShow: () => void;
}) {
	const { way, verdict, choice } = props;
	const { reading: on, went } = verdict;
	if (!went) return isToCome(verdict) ? <ToCome /> : null;
	const count = went[way];
	if (!count) return <span className="xp-zero">0</span>;
	const filter = { replayWent: way, on };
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
				choice.onFilter(filter);
				props.onShow();
			}}
		>
			{count}
		</button>
	);
}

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
	return besideWordsOf(
		resultOf(verdict).word,
		resultOf(than).word,
		beside.version,
	);
}

/** How the grid stands in its room: whole; how many cases it rests on told beside "Criterion", where the names leave room,
 * so that no head takes a second line; its columns closer; who answers left to the name's tooltip too; or without its counts and
 * score too, which the interval's tooltip says. */
type Form = "whole" | "cases first" | "drawn in" | "close" | "uncounted";
const FORMS: readonly Form[] = [
	"whole",
	"cases first",
	"drawn in",
	"close",
	"uncounted",
];

/** The widest a result says: its column holds room for it throughout. */
const WIDEST_RESULT = "~ can't tell";
/** The least the interval's cell is read in: under its head's words. */
const INTERVAL_LEAST: Record<Form, number> = {
	whole: 190,
	"cases first": 190,
	"drawn in": 150,
	close: 82,
	uncounted: 82,
};
/** The widest a graded one says. */
const WIDEST_GRADED = "▲ slightly better";
/** The least a result's cell is read in, its words over two lines. */
const RESULT_LEAST = 76;
/** The "≠" mark's cell: its 18 px button and a mark cell's 5 px padding on each side. */
const BESIDE_MARK = 28;

const replaysOf = ({ went }: Partial<CriterionVerdict> = {}): number =>
	went ? went.better + went.same + went.worse : 0;

const IN_REPLAYS = "in replays";

/** What a row says of itself while its column's head can't for all of them: in the room the row has under its cell, so that
 * nothing moves as it comes and goes. */
const RowFoot = (props: { title?: string; children: ReactNode }) => (
	<small className="row-foot" title={props.title}>
		{props.children}
	</small>
);

/** What the columns hold in the rows of graded criteria: grades, and the scale they are on. */
const gradedHeadsOf = ({ a, b }: ComparisonDetail) => ({
	worse: a,
	same: b,
	score: "Change",
	interval: <GradeScale />,
});

export function criterionColumnsOf(
	{ detail, itself, isJudging, choice, onShow, onBeside }: GridProps,
	form: Form,
): GridColumn<CriterionVerdict>[] {
	const { judges, comparison, a, b } = detail;
	const isWide = form === "whole" || form === "cases first";
	const questions = questionsOf(detail);
	const main = mainQuestionOf(detail);
	const numbers = numbersOf(detail);
	const verdicts = verdictsOf(detail);
	const every = detail.cases.length + (detail.untried?.length ?? 0);
	const onCasesOf = ({ cases }: Pick<CriterionVerdict, "cases">) =>
		`on ${cases} of ${nounOf(every, "case")}`;
	// one criterion is answered before another: the heads speak for all the rows, or each row for itself
	const isOneCount =
		!verdicts.some((each) => replaysOf(each)) ||
		(verdicts.every((each) => each.replaysAsked === undefined) &&
			new Set(verdicts.map((each) => `${replaysOf(each)} on ${each.cases}`))
				.size === 1);
	const replays = replaysOf(verdicts[0]);
	const inReplays =
		isOneCount && replays ? nounOf(replays, "replay") : IN_REPLAYS;
	const onCases = isOneCount ? onCasesOf(verdicts[0] ?? { cases: 0 }) : "";
	/** What each head says once every replay is judged, or said before: no column moves from one to the other. */
	const onAllCases = onCasesOf({ cases: detail.cases.length });
	const ofReplays =
		inReplays === IN_REPLAYS
			? nounOf(
					Math.max(
						0,
						...verdicts.map((each) => each.replaysAsked ?? replaysOf(each)),
					),
					"replay",
				)
			: IN_REPLAYS;
	/** Nothing of it before an answer is in. */
	const withResult =
		(cell: (verdict: CriterionVerdict) => ReactNode) =>
		(verdict: CriterionVerdict) =>
			hasResult(verdict) && cell(verdict);
	const countOf = (way: Way) => (verdict: CriterionVerdict) => (
		<Count {...{ way, verdict, choice, onShow }} />
	);
	const isGraded = ({ grader }: CriterionVerdict) => grader === "single";
	/** One of a graded criterion's own figures, where the others have a count or a score. */
	const gradeOf = (verdict: CriterionVerdict, which: "a" | "b" | "change") => {
		const grades = gradesOf(verdict);
		if (!grades) return isToCome(verdict) ? <ToCome /> : null;
		return (
			<span className={which === "a" ? "xp-faint" : undefined}>
				{grades[which]}
			</span>
		);
	};
	const hasCounts = form !== "uncounted";
	/** Under its name: how many of its replays went each way, or its grades where the columns are left out. */
	const gradedFoot = (verdict: CriterionVerdict) =>
		!hasCounts
			? gradesWordsOf(verdict)
			: verdict.went && (
					<>
						↓ {countOf("worse")(verdict)} · = {countOf("same")(verdict)} · ↑{" "}
						{countOf("better")(verdict)}
					</>
				);
	const resultCell = withResult((verdict) => {
		const { word, mark, tone } = resultOf(verdict);
		return (
			<span
				className={tone === "plain" ? undefined : `xp-${tone}`}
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
				{mark && (
					<span className={tone === "plain" ? "xp-mute" : undefined}>
						{mark}{" "}
					</span>
				)}
				{gradesOf(verdict)?.word ?? word}
			</span>
		);
	});
	const counted: GridColumn<CriterionVerdict>[] = [
		// as the graph reads: worse on the left
		{
			key: "worse",
			head: "Worse",
			title: "Replays judged worse",
			holds: "num",
			cell: (verdict) =>
				isGraded(verdict) ? gradeOf(verdict, "a") : countOf("worse")(verdict),
		},
		{
			key: "same",
			head: "Same",
			title: "Replays judged the same",
			holds: "num",
			cell: (verdict) =>
				isGraded(verdict) ? gradeOf(verdict, "b") : countOf("same")(verdict),
		},
		{
			key: "better",
			head: "Better",
			title: "Replays judged better",
			holds: "num",
			cell: (verdict) => !isGraded(verdict) && countOf("better")(verdict),
		},
		{
			key: "score",
			head: "Score",
			title:
				"A change from −100 to +100, 0 none: how much more often judges find this version better than worse, or its difference in pass rate",
			holds: "num",
			room: isWide ? 52 : 44,
			cell: (verdict) =>
				isGraded(verdict) ? (
					gradeOf(verdict, "change")
				) : isToCome(verdict) ? (
					<ToCome />
				) : (
					withResult((judged) => (
						<span title={scoreToldOf(judged, a, b)}>{figureOf(judged)}</span>
					))(verdict)
				),
		},
	];
	return [
		{
			key: "criterion",
			head: (
				<>
					Criterion
					{form === "whole" ? (
						<OnPart room={ofReplays}>{inReplays}</OnPart>
					) : (
						<OnPart room={onAllCases}>{onCases || inReplays}</OnPart>
					)}
				</>
			),
			...(form === "whole" ? {} : { title: inReplays }),
			isKey: true,
			stays: true,
			// never cut, never broken: a name is read whole on its line
			cell: (verdict) => {
				const counted = isOneCount ? "" : replaysCountedWords(verdict);
				const graded = isGraded(verdict) && gradedFoot(verdict);
				return (
					<span className="criterion-room">
						<CriterionNumber n={numbers.get(verdict.reading)} />
						<CriterionName
							name={verdict.reading}
							asked={questions.get(verdict.reading)}
						/>
						{(graded || counted) && (
							<RowFoot
								title={[scoreToldOf(verdict, a, b), onCasesOf(verdict)]
									.filter(Boolean)
									.join(" ")}
							>
								{graded}
								{graded && counted && " · "}
								{counted}
							</RowFoot>
						)}
					</span>
				);
			},
		},
		...(isWide || form === "drawn in"
			? [
					{
						key: "by",
						head: "By",
						width: isWide ? 57 : 50,
						cell: ({ reading, grader }: CriterionVerdict) => {
							const asked = questions.get(reading);
							return (
								<span
									className="answered-by"
									title={asked && answeredWordsOf(asked)}
								>
									{answeredByOf(asked ?? { grader })}
								</span>
							);
						},
					},
				]
			: []),
		{
			key: "result",
			head: isOnEarlierRubric(comparison) ? (
				<>
					Result
					<EarlierRubricPart />
				</>
			) : (
				"Result"
			),
			room: verdicts.some(isGraded) ? 118 : 96,
			...(form === "uncounted"
				? { least: RESULT_LEAST, givesWay: 1, isTwoLines: true }
				: {}),
			// SH3-10, V6-1: one not judged yet in the CLI's word. Its cell holds room for the widest it says from the first
			// replay on, so that nothing beside it moves as it changes
			cell: (verdict) => (
				<span
					className="xp-room"
					data-room={isGraded(verdict) ? WIDEST_GRADED : WIDEST_RESULT}
				>
					{isToCome(verdict) ? (
						<span>
							<span className="xp-mute">· </span>
							{isJudging ? "judging" : NOT_JUDGED}
						</span>
					) : (
						resultCell(verdict)
					)}
				</span>
			),
		},
		...(hasCounts ? counted : []),
		{
			key: "interval",
			head: (
				<IntervalHead
					{...(form === "whole" ? { on: onCases, room: onAllCases } : {})}
				/>
			),
			fills: true,
			least: INTERVAL_LEAST[form],
			hasHeadInOneLine: form !== "uncounted",
			cell: (verdict) => (
				<span className="interval-room">
					<IntervalCell
						verdict={{
							spread: itself?.find(({ reading }) => reading === verdict.reading)
								?.spread,
							...verdict,
						}}
						cases={detail.cases}
						a={a}
						b={b}
						isMain={verdict.reading === main}
						onCases={() => {
							choice.onFilter({ all: true });
							onShow();
						}}
					/>
					{!isOneCount && isWide && <RowFoot>{onCasesOf(verdict)}</RowFoot>}
				</span>
			),
		},
		...(comparison?.beside
			? [
					{
						key: "beside",
						// D2-9: the button's room and the mark cell's padding: never cut
						holds: "mark" as const,
						width: BESIDE_MARK,
						cell: (verdict: CriterionVerdict) => {
							const told = besideOf(verdict, comparison.beside);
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
				]
			: []),
	];
}

interface GridProps {
	detail: ComparisonDetail;
	/** The original against itself: how far each question's scale moves before a result. */
	itself?: readonly OverviewVerdict[] | undefined;
	/** Its judges are at work: what isn't judged yet is said to be coming. */
	isJudging?: boolean;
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
		}) ?? "uncounted";
	return (
		<div
			ref={ref}
			className={
				form === "whole" || form === "cases first" ? undefined : "xp-close"
			}
		>
			<DataGrid
				component="CriterionGrid"
				label="results by criterion"
				onLeast={(need) => {
					if (measured[form] !== need)
						setLeast({ names, of: { ...measured, [form]: need } });
				}}
				columns={criterionColumnsOf(props, form)}
				groups={questionGroupsOf(props.detail).map((group) =>
					isGradedBand(group)
						? { ...group, heads: gradedHeadsOf(props.detail) }
						: group,
				)}
				keyOf={({ reading }) => reading}
			/>
		</div>
	);
}
