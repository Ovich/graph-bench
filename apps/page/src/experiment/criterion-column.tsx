// A criterion's column wherever results stand in marks: its name whole at the head, a mark a row. Its width
// is the name's and how many there are, never what the rows hold: nothing moves as results come in.
import type { OverviewVerdict, RubricCriterion } from "@graph-bench/contracts";
import type { GridColumn } from "../lib/data-grid";
import { CriterionName, identifierWidthOf } from "./criterion-name";
import { ResultMark } from "./verdict-parts";

/** What all of them take at least, so that few of them don't crowd. */
const ALL_LEAST = 240;

/** A head's room around its name, in pixels. */
const AROUND = 12;

/** How wide a head is with its name whole on one line: a name is never broken. */
const namedWidthOf = (name: string): number => identifierWidthOf(name) + AROUND;

export const criterionColumnsOf = <Row,>(
	questions: readonly RubricCriterion[],
	verdictsIn: (row: Row) => readonly OverviewVerdict[],
): GridColumn<Row>[] =>
	questions.map((question, at) => ({
		key: `on ${question.name}`,
		head: (
			<CriterionName
				name={question.name}
				asked={question}
				n={at + 1}
				numberIs="told"
			/>
		),
		holds: "mark",
		width: Math.max(
			namedWidthOf(question.name),
			Math.ceil(ALL_LEAST / questions.length),
		),
		cell: (row) => (
			<ResultMark
				verdict={verdictsIn(row).find(
					({ reading }) => reading === question.name,
				)}
			/>
		),
	}));
