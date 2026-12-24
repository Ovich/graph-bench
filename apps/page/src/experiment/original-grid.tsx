// The questions as the original's own replays answer them: its count on each, or how far its judging is; nothing is better or
// worse than itself (runs-cases-waves#D18, #D36).
import {
	type ComparisonDetail,
	type CriterionVerdict,
	NOT_JUDGED,
	type OwnAnswers,
} from "@graph-bench/contracts";
import { DataGrid } from "../lib/data-grid";
import { answeredWordsOf, CriterionName } from "./criterion-name";
import { questionGroupsOf, questionsOf } from "./questions";
import { isOnEarlierRubric } from "./verdict-figures";
import { EarlierRubricPart } from "./verdict-parts";

/** `9 of 14 yes`, `3.4 of 5`. */
const answersWords = (own: OwnAnswers) =>
	"yes" in own
		? `${own.yes} of ${own.of} yes`
		: `${own.mean.toFixed(1)} of ${own.of}`;

function OwnAnswer(props: {
	verdict: CriterionVerdict;
	own: OwnAnswers | undefined;
	isJudging: boolean;
}) {
	const { own, verdict, isJudging } = props;
	if (own) return answersWords(own);
	return (
		<span className="xp-faint">
			{isJudging
				? "being judged"
				: verdict.standing === "not judged yet"
					? NOT_JUDGED
					: "compares two replays"}
		</span>
	);
}

export function OriginalGrid(props: {
	detail: ComparisonDetail;
	isJudging: boolean;
}) {
	const { detail, isJudging } = props;
	const questions = questionsOf(detail);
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
						<CriterionName name={reading} asked={questions.get(reading)} />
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
					fills: true,
					cell: (verdict) => (
						<OwnAnswer
							{...{ verdict, isJudging }}
							own={detail.answers?.[verdict.reading]}
						/>
					),
				},
			]}
			groups={questionGroupsOf(detail)}
			keyOf={({ reading }) => reading}
		/>
	);
}
