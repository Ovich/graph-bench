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
import {
	answeredWordsOf,
	CriterionName,
	CriterionNumber,
} from "./criterion-name";
import { groupsOf } from "./questions";
import { dayTimeOf } from "./verdict-figures";

const ANSWERED_BY: Record<CriterionGrader, string> = {
	pairwise: "judges, side by side",
	single: "judges, 1 to 5",
	"yes or no": "judges, yes or no",
	programmatic: "a script",
};

const columnsOf = (
	numbers: ReadonlyMap<string, number>,
): GridColumn<RubricCriterion>[] => [
	{
		key: "name",
		head: "Criterion",
		isKey: true,
		givesWay: 3,
		least: 80,
		cell: (question) => (
			<>
				<CriterionNumber n={numbers.get(question.name)} />
				<CriterionName
					name={question.name}
					asked={question}
					isInRow={question.scale !== undefined}
				/>
			</>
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
	const groups = groupsOf(props.questions, props.steps);
	const numbers = new Map(
		groups
			.flatMap(({ rows }) => rows)
			.map(({ name }, at) => [name, at + 1] as const),
	);
	return (
		<DataGrid
			component="QuestionGrid"
			label="rubric"
			columns={columnsOf(numbers)}
			groups={groups}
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
					{pickOf("in force", undefined, "The criteria used now")}
				</div>
			)}
			<QuestionGrid questions={shown?.criteria ?? questions} steps={steps} />
		</div>
	);
}
