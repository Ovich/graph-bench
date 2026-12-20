// An experiment's questions, as it asks them: each by its name, what it asks, who answers it. Pressed, a graded one says
// what each grade means.
import {
	type CriterionGrader,
	type ExperimentState,
	questionWordsOf,
	type RubricCriterion,
} from "@graph-bench/contracts";
import { DataGrid, type GridColumn } from "../lib/data-grid";
import { answeredWordsOf, CriterionName } from "./criterion-name";
import { groupsOf } from "./questions";

const ANSWERED_BY: Record<CriterionGrader, string> = {
	pairwise: "judges, side by side",
	single: "judges, 1 to 5",
	"yes or no": "judges, yes or no",
	programmatic: "a program",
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
		cell: (question) => questionWordsOf(question) ?? answeredWordsOf(question),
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

export function QuestionGrid(props: {
	questions: readonly RubricCriterion[];
	steps: Pick<ExperimentState, "workOn" | "final">;
}) {
	return (
		<DataGrid
			component="QuestionGrid"
			label="questions"
			columns={columns}
			groups={groupsOf(props.questions, props.steps)}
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
