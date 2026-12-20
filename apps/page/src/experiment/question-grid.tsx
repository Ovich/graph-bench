// An experiment's questions, as it asks them: each by its name, what it asks, who answers it. Pressed, a graded one says
// what each grade means.
import {
	type CriterionGrader,
	questionWordsOf,
	type RubricCriterion,
} from "@graph-bench/contracts";
import { DataGrid, type GridColumn } from "../lib/data-grid";
import { CriterionName } from "./criterion-name";

const ANSWERED_BY: Record<CriterionGrader, string> = {
	pairwise: "a judge, side by side",
	single: "a judge, 1 to 5",
	"yes or no": "a judge, yes or no",
	programmatic: "a check",
};

const columns: GridColumn<RubricCriterion>[] = [
	{
		key: "name",
		head: "Question",
		isKey: true,
		givesWay: 3,
		least: 80,
		cell: (question) => (
			<CriterionName
				name={question.name}
				asked={question}
				isInRow={question.scale !== undefined}
			/>
		),
	},
	{
		key: "asks",
		head: "Asks",
		givesWay: 1,
		least: 80,
		isRead: true,
		cell: questionWordsOf,
	},
	{
		key: "by",
		head: "Answered by",
		givesWay: 2,
		least: 60,
		cell: ({ grader }) => (
			<span className="xp-faint">{ANSWERED_BY[grader]}</span>
		),
	},
];

export function QuestionGrid(props: { questions: readonly RubricCriterion[] }) {
	const guarded = props.questions.filter((each) => each.guardrail);
	const toWin = props.questions.filter((each) => !each.guardrail);
	return (
		<DataGrid
			component="QuestionGrid"
			label="questions"
			columns={columns}
			groups={[
				...(toWin.length ? [{ rows: toWin }] : []),
				...(guarded.length
					? [{ name: "Must not get worse", rows: guarded }]
					: []),
			]}
			keyOf={({ name }) => name}
			rowOf={({ scale }) =>
				scale
					? {
							more: (
								<ol className="xp-scale">
									{scale.map((means) => (
										<li key={means}>{means}</li>
									))}
								</ol>
							),
						}
					: {}
			}
		/>
	);
}
