// The questions as the original's own replays answer them: its count on each, or how far its judging is, and its noise band
// on the axis a version's results stand on; nothing is better or worse than itself (runs-cases-waves#D18, #D36).
import {
	type ComparisonDetail,
	type CriterionVerdict,
	gradeWords,
	NOT_JUDGED,
	type OwnAnswers,
} from "@graph-bench/contracts";
import { DataGrid } from "../lib/data-grid";
import {
	answeredWordsOf,
	CriterionName,
	CriterionNumber,
} from "./criterion-name";
import { gradedHeaded } from "./grade-plot";
import { IntervalCell } from "./interval-graph";
import { IntervalHead } from "./interval-tips";
import {
	mainQuestionOf,
	numbersOf,
	questionGroupsOf,
	questionsOf,
} from "./questions";
import { isOnEarlierRubric } from "./verdict-figures";
import { EarlierRubricPart } from "./verdict-parts";

/** `9 of 14 yes`, `3.4 of 5`, or, of a check that gives a share, `64 % on average`. */
const answersWords = (own: OwnAnswers, isGraded: boolean) =>
	"yes" in own
		? `${own.yes} of ${own.of} yes`
		: isGraded
			? `${gradeWords(own.mean)} of 5`
			: `${Math.round(own.mean * 100)} % on average`;

function OwnAnswer(props: {
	verdict: CriterionVerdict;
	own: OwnAnswers | undefined;
	isJudging: boolean;
}) {
	const { own, verdict, isJudging } = props;
	if (own)
		return (
			<span
				title={"mean" in own ? `The average of ${own.of} replays` : undefined}
			>
				{answersWords(own, verdict.grader === "single")}
			</span>
		);
	return (
		<span className="xp-faint">
			{isJudging
				? "being judged"
				: verdict.standing === "not judged yet"
					? NOT_JUDGED
					: // its band says what it came to
						!verdict.spread && "compares two replays"}
		</span>
	);
}

/** Room for the widest an answer says: the bands beside it stay where they are as it comes in. */
const OWN_ROOM = 150;

/** The verdict as its row draws it: no band before its last answer is in. */
const asDrawn = (
	{ spread, ...verdict }: CriterionVerdict,
	isJudging: boolean,
): CriterionVerdict =>
	!spread || (isJudging && verdict.answered.count < verdict.answered.of)
		? verdict
		: { ...verdict, spread };

export function OriginalGrid(props: {
	detail: ComparisonDetail;
	isJudging: boolean;
	/** The cases behind it, brought into view. */
	onCases: () => void;
}) {
	const { detail, isJudging } = props;
	const questions = questionsOf(detail);
	const main = mainQuestionOf(detail);
	const numbers = numbersOf(detail);
	return (
		<DataGrid
			component="CriterionGrid"
			label="the original by criterion"
			columns={[
				{
					key: "criterion",
					head: "Criterion",
					isKey: true,
					stays: true,
					cell: ({ reading }) => (
						<>
							<CriterionNumber n={numbers.get(reading)} />
							<CriterionName name={reading} asked={questions.get(reading)} />
						</>
					),
				},
				{
					key: "by",
					head: "By",
					title: "Who answers it",
					cell: ({ reading, grader }) => {
						const asked = questions.get(reading);
						return (
							<span
								className="xp-faint"
								title={asked && answeredWordsOf(asked)}
							>
								{grader === "programmatic" ? "check" : "judge"}
							</span>
						);
					},
				},
				{
					key: "own",
					head: (
						<>
							The original
							{isOnEarlierRubric(detail.comparison) && <EarlierRubricPart />}
						</>
					),
					room: OWN_ROOM,
					cell: (verdict) => (
						<OwnAnswer
							{...{ verdict, isJudging }}
							own={detail.answers?.[verdict.reading]}
						/>
					),
				},
				{
					key: "interval",
					head: <IntervalHead />,
					fills: true,
					least: 82,
					cell: (verdict) => (
						<span className="interval-room">
							<IntervalCell
								verdict={asDrawn(verdict, isJudging)}
								cases={detail.cases}
								a={detail.a}
								b={detail.b}
								isMain={verdict.reading === main}
								onCases={props.onCases}
							/>
						</span>
					),
				},
			]}
			groups={gradedHeaded(questionGroupsOf(detail))}
			keyOf={({ reading }) => reading}
		/>
	);
}
