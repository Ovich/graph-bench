// An experiment's questions, as it asks them: each by its name, what it asks, who answers it. Pressed, a graded one says
// what each grade means. The sets of them that held before are read in the same place, one at a time.
import {
	type CriterionGrader,
	type ExperimentState,
	type HeldRubric,
	questionWordsOf,
	type RubricCriterion,
} from "@graph-bench/contracts";
import { useState } from "react";
import { DataGrid, type GridColumn } from "../lib/data-grid";
import { answeredWordsOf, CriterionName } from "./criterion-name";
import { groupsOf } from "./questions";
import { dayTimeOf } from "./verdict-figures";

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
			label="rubric"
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

/** The questions in force; with others before them, each set's number to read it by, when it began in the tip. */
export function Rubric(props: {
	questions: readonly RubricCriterion[];
	earlier?: readonly HeldRubric[] | undefined;
	steps: Pick<ExperimentState, "workOn" | "final">;
}) {
	const { questions, earlier = [], steps } = props;
	const [numbered, setNumbered] = useState<number>();
	const shown = earlier.find(({ n }) => n === numbered);
	const pickOf = (words: string, n: number | undefined, title: string) => (
		<button
			key={words}
			type="button"
			className="rubric-pick"
			aria-pressed={n === shown?.n}
			title={title}
			onClick={() => setNumbered(n)}
		>
			{words}
		</button>
	);
	return (
		<div className="xp-block" data-component="Rubric">
			{earlier.length > 0 && (
				<div className="rubric-picks">
					{earlier.map(({ n, at }) =>
						pickOf(`rubric ${n}`, n, `Used from ${dayTimeOf(at)}`),
					)}
					{pickOf("in force", undefined, "The questions asked now")}
				</div>
			)}
			<QuestionGrid questions={shown?.criteria ?? questions} steps={steps} />
		</div>
	);
}
